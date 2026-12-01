/**
 * SLAService.gs — SLA calculation in WORKING minutes (Asia/Bangkok).
 *
 * Counting rules:
 *  - The clock starts at submitted_at (first submission).
 *  - Only working minutes count: working days (setting `working_days`), between
 *    `working_hours_start` and `working_hours_end`, excluding `holidays_json` dates.
 *    If an SLA row has working_hours_only = false, calendar minutes are used instead.
 *  - While status is NEED_INFO the clock is paused. On resubmission (NEED_INFO -> SUBMITTED)
 *    due_at is extended by the working minutes spent paused. Each pause is recorded in
 *    STATUS_HISTORY (entering and leaving NEED_INFO), which is the SLA history.
 *  - Response SLA = time from submitted_at to received_at.
 */

var DAY_MS_ = 24 * 3600 * 1000;
var BKK_OFFSET_MS_ = 7 * 3600 * 1000;

function SLA_config_() {
  var parseHm = function (s, dflt) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : dflt;
  };
  return {
    start: parseHm(Settings_get_('working_hours_start'), 510),
    end: parseHm(Settings_get_('working_hours_end'), 990),
    days: String(Settings_get_('working_days') || '1,2,3,4,5').split(',').map(Number),
    holidays: parseJson_(Settings_get_('holidays_json'), [])
  };
}

function SLA_bkkMidnight_(ms) {
  return Math.floor((ms + BKK_OFFSET_MS_) / DAY_MS_) * DAY_MS_ - BKK_OFFSET_MS_;
}

function SLA_isWorkingDay_(ms, cfg) {
  var p = bangkokParts_(new Date(ms));
  var ymd = p.year + '-' + padNumber_(p.month, 2) + '-' + padNumber_(p.day, 2);
  return cfg.days.indexOf(p.weekday) >= 0 && cfg.holidays.indexOf(ymd) < 0;
}

/** Add working minutes to a date. Pure given cfg. */
function SLA_addWorkingMinutes_(startDate, minutes, cfg) {
  var cursor = new Date(startDate).getTime();
  var remaining = Math.max(0, Number(minutes) || 0);
  for (var guard = 0; guard < 3660; guard++) {
    var midnight = SLA_bkkMidnight_(cursor);
    if (!SLA_isWorkingDay_(cursor, cfg)) { cursor = midnight + DAY_MS_ + cfg.start * 60000; continue; }
    var minuteOfDay = (cursor - midnight) / 60000;
    if (minuteOfDay < cfg.start) { cursor = midnight + cfg.start * 60000; minuteOfDay = cfg.start; }
    if (minuteOfDay >= cfg.end) { cursor = midnight + DAY_MS_ + cfg.start * 60000; continue; }
    var available = cfg.end - minuteOfDay;
    if (remaining <= available) return new Date(cursor + remaining * 60000);
    remaining -= available;
    cursor = midnight + DAY_MS_ + cfg.start * 60000;
  }
  throw new Error('SLA calculation exceeded 10 years');
}

/** Working minutes between two dates. Pure given cfg. */
function SLA_workingMinutesBetween_(fromDate, toDate, cfg) {
  var a = new Date(fromDate).getTime(), b = new Date(toDate).getTime();
  if (b <= a) return 0;
  var total = 0;
  var cursor = a;
  for (var guard = 0; guard < 3660 && cursor < b; guard++) {
    var midnight = SLA_bkkMidnight_(cursor);
    var dayEnd = midnight + DAY_MS_;
    if (SLA_isWorkingDay_(cursor, cfg)) {
      var ws = Math.max(cursor, midnight + cfg.start * 60000);
      var we = Math.min(b, midnight + cfg.end * 60000);
      if (we > ws) total += (we - ws) / 60000;
    }
    cursor = dayEnd;
  }
  return Math.round(total);
}

/** SLA row for a priority (and optional media type); falls back to defaults. */
function SLA_rule_(priority, mediaTypeId) {
  var p = PRIORITY[priority] ? priority : PRIORITY.NORMAL;
  var rows = [];
  try {
    rows = Repo_where_('SLA_SETTINGS', function (r) {
      return r.priority_code === p && toBool_(r.is_active) && (r.media_type_id || '') === (mediaTypeId || '');
    });
  } catch (e) { rows = []; }
  if (rows.length) {
    return {
      response_minutes: toNum_(rows[0].response_minutes),
      completion_minutes: toNum_(rows[0].completion_minutes),
      working_hours_only: rows[0].working_hours_only === '' ? true : toBool_(rows[0].working_hours_only)
    };
  }
  var d = DEFAULT_SLA.filter(function (x) { return x.priority_code === p; })[0];
  return { response_minutes: d.response_minutes, completion_minutes: d.completion_minutes, working_hours_only: true };
}

function SLA_computeDue_(startIso, priority, kind, mediaTypeId) {
  var rule = SLA_rule_(priority, mediaTypeId);
  var minutes = kind === 'response' ? rule.response_minutes : rule.completion_minutes;
  if (!rule.working_hours_only) return new Date(new Date(startIso).getTime() + minutes * 60000).toISOString();
  return SLA_addWorkingMinutes_(startIso, minutes, SLA_config_()).toISOString();
}

/** On resume from NEED_INFO: extend due_at by working minutes spent paused. */
function SLA_extendForPause_(news) {
  var hist = Repo_where_('STATUS_HISTORY', function (h) { return h.news_id === news.news_id && h.new_status === STATUS.NEED_INFO; });
  if (!hist.length || !news.due_at) return news.due_at;
  hist.sort(function (a, b) { return a.timestamp < b.timestamp ? -1 : 1; });
  var pausedAt = hist[hist.length - 1].timestamp;
  var cfg = SLA_config_();
  var paused = SLA_workingMinutesBetween_(pausedAt, nowIso_(), cfg);
  return SLA_addWorkingMinutes_(news.due_at, paused, cfg).toISOString();
}

var SLA_TERMINAL_ = ['COMPLETED', 'REJECTED', 'CANCELLED', 'DRAFT'];

/** ON_TRACK | DUE_SOON | OVERDUE | PAUSED | DONE | NONE */
function SLA_state_(news, nowMs) {
  if (SLA_TERMINAL_.indexOf(news.status) >= 0) return 'DONE';
  if (news.status === STATUS.NEED_INFO) return 'PAUSED';
  if (!news.due_at) return 'NONE';
  var now = nowMs || Date.now();
  var due = new Date(news.due_at).getTime();
  if (now > due) return 'OVERDUE';
  var soon = toNum_(Settings_get_('due_soon_minutes'), 240) * 60000;
  return due - now <= soon ? 'DUE_SOON' : 'ON_TRACK';
}

/** Time-driven job: notify coordinators about due-soon/overdue items (deduplicated per day). */
function SLA_scan_() {
  var coordinators = Notify_usersWithRole_(ROLE.PR_COORDINATOR);
  var today = new Date().toISOString().substring(0, 10);
  Repo_all_('NEWS_REQUESTS').forEach(function (n) {
    var st = SLA_state_(n);
    if (st !== 'OVERDUE' && st !== 'DUE_SOON') return;
    var type = st === 'OVERDUE' ? 'SLA_OVERDUE' : 'SLA_DUE_SOON';
    var title = st === 'OVERDUE' ? 'งานเกินกำหนด' : 'งานใกล้ครบกำหนด';
    var recipients = coordinators.concat(
      Repo_where_('ASSIGNMENTS', { news_id: n.news_id, status: 'ACTIVE' }).map(function (a) { return a.assignee_id; }));
    Notify_send_(recipients, n.news_id, type, title, (n.news_code || '') + ' ' + n.title, type + ':' + n.news_id + ':' + today);
  });
}
