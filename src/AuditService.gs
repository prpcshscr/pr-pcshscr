/**
 * AuditService.gs — append-only audit trail (AUDIT_LOGS). Details are redacted (no emails/tokens).
 */

function Audit_log_(actorId, action, entityType, entityId, oldVersion, newVersion, detail, result) {
  try {
    Repo_insert_('AUDIT_LOGS', {
      actor_id: actorId || 'SYSTEM',
      action: action,
      entity_type: entityType,
      entity_id: entityId || '',
      request_id: currentRequestId_(),
      old_version: oldVersion === undefined ? '' : oldVersion,
      new_version: newVersion === undefined ? '' : newVersion,
      sanitized_detail: redact_(typeof detail === 'string' ? detail : JSON.stringify(detail || {})).substring(0, 2000),
      timestamp: nowIso_(),
      result: result || 'SUCCESS'
    });
  } catch (e) {
    console.error('audit write failed: ' + redact_(e.message));
  }
}

/** Paginated audit view for SUPER_ADMIN. */
function Audit_list_(user, query) {
  Authz_require_(user, PERM.AUDIT_VIEW);
  var q = query || {};
  var rows = Repo_all_('AUDIT_LOGS').filter(function (r) {
    if (q.action && r.action !== q.action) return false;
    if (q.entityId && r.entity_id !== q.entityId) return false;
    return true;
  });
  var page = Repo_paginate_(rows, q.page, q.pageSize || 50, 'timestamp', 'desc');
  var names = Users_nameMap_();
  page.items = page.items.map(function (r) { var o = Repo_public_(r); o.actor_name = names[r.actor_id] || (r.actor_id === 'SYSTEM' ? 'ระบบ' : r.actor_id); return o; });
  return page;
}
