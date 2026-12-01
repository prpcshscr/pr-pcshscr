/**
 * DriveService.gs — Google Drive storage.
 * - Folders are referenced by ID; lookup-before-create keeps retries idempotent.
 * - Sharing is never opened to "Anyone with the link". Files stay owned by the script owner;
 *   users download through authorized server calls (small files) only.
 * - Uses DriveApp (works with Shared Drive folders when ROOT_FOLDER_ID points into one and
 *   the owner account has Content manager access).
 */

function Drive_folderIds_() {
  return parseJson_(getProp_(PROP.FOLDER_IDS), {});
}

function Drive_root_() {
  var id = getProp_(PROP.ROOT_FOLDER_ID);
  if (!id) fail_(ERR.NOT_CONFIGURED, 'ยังไม่ได้ตั้งค่า ROOT_FOLDER_ID');
  return DriveApp.getFolderById(id);
}

/** Find a child folder by exact name, or create it. Idempotent. */
function Drive_ensureChild_(parent, name) {
  var it = parent.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return parent.createFolder(name);
}

function Drive_systemFolder_(top, sub) {
  var ids = Drive_folderIds_();
  var key = sub ? top + '/' + sub : top;
  if (ids[key]) {
    try { return DriveApp.getFolderById(ids[key]); } catch (e) { /* fall through and repair */ }
  }
  var f = Drive_ensureChild_(Drive_root_(), top);
  if (sub) f = Drive_ensureChild_(f, sub);
  return f;
}

/**
 * Ensure the news folder exists. Drafts live in 01_NEWS/DRAFTS/<news_id>; at submission the
 * folder is renamed to the news code and moved to 01_NEWS/FY<year>/. Stores drive_folder_id.
 * Caller must hold the lock (it writes NEWS_REQUESTS).
 */
function Drive_ensureNewsFolder_(news) {
  if (news.drive_folder_id) {
    try { return DriveApp.getFolderById(news.drive_folder_id); } catch (e) { /* recreate below */ }
  }
  var parent = Drive_systemFolder_('01_NEWS', 'DRAFTS');
  var folder = Drive_ensureChild_(parent, news.news_id);
  NEWS_SUBFOLDERS.forEach(function (s) { Drive_ensureChild_(folder, s); });
  Repo_update_('NEWS_REQUESTS', news.news_id, { drive_folder_id: folder.getId() });
  news.drive_folder_id = folder.getId();
  return folder;
}

/** Move a draft folder into FY<year>/<news_code>. Idempotent. */
function Drive_finalizeNewsFolder_(news) {
  var folder = Drive_ensureNewsFolder_(news);
  var fyFolder = Drive_ensureChild_(Drive_systemFolder_('01_NEWS'), 'FY' + news.fiscal_year);
  if (folder.getName() !== news.news_code) folder.setName(news.news_code);
  var parents = folder.getParents();
  var alreadyThere = false;
  while (parents.hasNext()) if (parents.next().getId() === fyFolder.getId()) alreadyThere = true;
  if (!alreadyThere) folder.moveTo(fyFolder);
  return folder;
}

function Drive_subfolder_(news, name) {
  return Drive_ensureChild_(Drive_ensureNewsFolder_(news), name);
}

/** Save a base64 upload. Returns the created Drive file. Validation happens in the caller. */
function Drive_saveBase64_(folder, fileName, mimeType, base64) {
  var bytes = Utilities.base64Decode(base64);
  var blob = Utilities.newBlob(bytes, mimeType, safeFileName_(fileName));
  return folder.createFile(blob);
}

/** Rename original attachments to the naming convention after a code is assigned. */
function Drive_applyNamingConvention_(news) {
  var atts = Repo_where_('ATTACHMENTS', function (a) {
    return a.news_id === news.news_id && !toBool_(a.is_deleted) && a.file_id && a.asset_type === 'ORIGINAL';
  });
  atts.sort(function (a, b) { return a.uploaded_at < b.uploaded_at ? -1 : 1; });
  atts.forEach(function (a, i) {
    var ext = fileExtension_(a.file_name);
    var name = news.news_code + '_ORIGINAL_' + padNumber_(i + 1, 3) + (ext ? '.' + ext : '');
    try {
      var f = DriveApp.getFileById(a.file_id);
      if (f.getName() !== name) f.setName(name);
    } catch (e) {
      console.warn('rename failed for attachment ' + a.attachment_id);
    }
  });
}

/** Return file content as base64 for small authorized downloads. */
function Drive_readSmallFile_(fileId, maxBytes) {
  var f = DriveApp.getFileById(fileId);
  if (f.getSize() > maxBytes) return null;
  var blob = f.getBlob();
  return { name: f.getName(), mimeType: blob.getContentType(), base64: Utilities.base64Encode(blob.getBytes()) };
}

/** Thumbnail (base64 PNG) for image previews; null if unavailable. */
function Drive_thumbnail_(fileId) {
  try {
    var thumb = DriveApp.getFileById(fileId).getThumbnail();
    return thumb ? 'data:' + thumb.getContentType() + ';base64,' + Utilities.base64Encode(thumb.getBytes()) : null;
  } catch (e) { return null; }
}
