# ROLE & PERMISSION MATRIX

Defaults come from `ROLE_PERMISSION_MAP` (src/Authorization.gs) and are seeded into PERMISSIONS / ROLE_PERMISSIONS. At runtime the
**sheet is authoritative**; re-running setup never overwrites a role that already has mappings. Every active registered user implicitly
has USER. A user may hold several roles.

| Permission | USER | PR_COORDINATOR | CONTENT_EDITOR | MEDIA_CREATOR | REVIEWER | APPROVER | PUBLISHER | SUPER_ADMIN |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| news.create | ✔ | | | | | | | |
| news.view_own | ✔ | | | | | | | |
| news.view_all | | ✔ | | | | ✔ | | ✔ |
| news.view_assigned | | | ✔ | ✔ | ✔ | | ✔ | |
| news.receive, request_info, assign, set_priority, close, cancel_any | | ✔ | | | | | | |
| content.edit, content.ai | | | ✔ | | | | | |
| media.upload | | | | ✔ | | | | |
| review.perform | | | | | ✔ | | | |
| approval.decide | | | | | | ✔ | | |
| publish.record | | | | | | | ✔ | |
| dashboard.admin | | ✔ | | | | ✔ | | ✔ |
| dashboard.executive | | | | | | ✔ | | |
| report.export | | ✔ | | | | ✔ | | ✔ |
| user.manage, settings.manage, audit.view, backup.run | | | | | | | | ✔ |

## Object-level rules (always enforced on the server)
- Drafts are visible only to their owner. Other news: the owner, `news.view_all`, or someone with an active assignment on that news.
- Requests for news you cannot see return **NOT_FOUND** (not FORBIDDEN), so IDs cannot be probed.
- Workflow steps also require the actor to be *assigned* in that role (see WORKFLOW.md).
- Separation of duties: a person assigned as CONTENT_EDITOR or MEDIA_CREATOR on a news cannot be assigned REVIEWER on it (and the
  reverse); a reviewer cannot pass a media version they created.
- SUPER_ADMIN manages users and settings but has no workflow bypass.
- Role, email, user id and status values sent by the client are ignored; identity comes from the Google session.
