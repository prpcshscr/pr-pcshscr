# WORKFLOW — Status State Machine

Implemented in [src/WorkflowService.gs](../src/WorkflowService.gs) (`TRANSITIONS`, `WORKFLOW_GUARDS`). Any transition not listed is
rejected with `INVALID_TRANSITION`.

Actor tokens: **OWNER** = the submitter; **ROLE:X** = holds role X; **ASSIGNED:X** = holds role X *and* is actively assigned to this news
in role X; **SYSTEM** = internal services only. SUPER_ADMIN has **no bypass**.

| From | To | Who | Remark | Guard |
|---|---|---|:-:|---|
| DRAFT | SUBMITTED | OWNER (Submit button) | | required fields + both certifications |
| DRAFT | CANCELLED | OWNER | | |
| SUBMITTED | RECEIVED | ROLE:PR_COORDINATOR | | creates media sub-tasks M01, M02, … |
| SUBMITTED | NEED_INFO | ROLE:PR_COORDINATOR | ✔ | |
| SUBMITTED | CANCELLED | OWNER, ROLE:PR_COORDINATOR | ✔ | |
| RECEIVED | NEED_INFO | ROLE:PR_COORDINATOR | ✔ | |
| RECEIVED | ASSIGNED | ROLE:PR_COORDINATOR | | a CONTENT_EDITOR is assigned |
| RECEIVED | CANCELLED | ROLE:PR_COORDINATOR | ✔ | |
| NEED_INFO | SUBMITTED | OWNER (Submit button) | | same as submission; SLA due date extended by the paused working time |
| NEED_INFO | CANCELLED | OWNER, ROLE:PR_COORDINATOR | ✔ | |
| ASSIGNED | CONTENT_PROCESSING | ASSIGNED:CONTENT_EDITOR | | |
| ASSIGNED | NEED_INFO, CANCELLED | ROLE:PR_COORDINATOR | ✔ | |
| CONTENT_PROCESSING | CONTENT_REVIEW | ASSIGNED:CONTENT_EDITOR | | a content draft exists (AI_CONTENTS) |
| CONTENT_PROCESSING | NEED_INFO | ROLE:PR_COORDINATOR, ASSIGNED:CONTENT_EDITOR | ✔ | |
| CONTENT_REVIEW | CONTENT_APPROVED | ASSIGNED:REVIEWER | | reviewer is not the assigned editor |
| CONTENT_REVIEW | CONTENT_REVISION | ASSIGNED:REVIEWER | ✔ | |
| CONTENT_REVISION | CONTENT_REVIEW | ASSIGNED:CONTENT_EDITOR | | draft exists |
| CONTENT_APPROVED | MEDIA_PRODUCTION | ROLE:PR_COORDINATOR, ASSIGNED:CONTENT_EDITOR | | media tasks exist |
| CONTENT_APPROVED | PENDING_APPROVAL | ASSIGNED:REVIEWER | | no media, or every media task already PASSED by a separate reviewer (e.g. after a content-only change) |
| MEDIA_PRODUCTION | MEDIA_REVIEW | ASSIGNED:MEDIA_CREATOR (automatic when the last task is submitted) | | every task SUBMITTED or PASSED |
| MEDIA_REVIEW | PENDING_APPROVAL | ASSIGNED:REVIEWER | | every current version PASSED and was not created by this reviewer |
| MEDIA_REVIEW | MEDIA_REVISION | ASSIGNED:REVIEWER (automatic when all are reviewed and one failed) | ✔ | |
| MEDIA_REVISION | MEDIA_REVIEW | ASSIGNED:MEDIA_CREATOR (automatic on submit) | | every task SUBMITTED or PASSED |
| PENDING_APPROVAL | APPROVED | ROLE:APPROVER | | a valid APPROVALS record exists |
| PENDING_APPROVAL | CONTENT_REVISION, MEDIA_REVISION, REJECTED | ROLE:APPROVER | ✔ | |
| APPROVED / SCHEDULED | SCHEDULED, PARTIALLY_PUBLISHED, PUBLISHED | ASSIGNED:PUBLISHER | | valid approval; PUBLICATIONS rows with URLs for some / all requested platforms |
| APPROVED / SCHEDULED | CONTENT_REVISION, MEDIA_REVISION | SYSTEM | ✔ | change after approval → approval invalidated |
| PARTIALLY_PUBLISHED | PUBLISHED | ASSIGNED:PUBLISHER | | all platforms published |
| PUBLISHED | COMPLETED | ROLE:PR_COORDINATOR | | |

Terminal states: COMPLETED, REJECTED, CANCELLED.

Every transition writes STATUS_HISTORY: `news_id, previous_status, new_status, actor_id, actor_role, remark, timestamp, request_id, version`.

## Kanban columns
| Column | Statuses | Drop target |
|---|---|---|
| ข่าวใหม่ | SUBMITTED, RECEIVED | RECEIVED |
| รอข้อมูล | NEED_INFO | NEED_INFO (asks for a remark) |
| วิเคราะห์ข่าว | ASSIGNED, CONTENT_PROCESSING, CONTENT_REVISION | CONTENT_PROCESSING |
| ผลิตสื่อ | CONTENT_APPROVED, MEDIA_PRODUCTION, MEDIA_REVISION | MEDIA_PRODUCTION |
| ตรวจสอบ | CONTENT_REVIEW, MEDIA_REVIEW | (use the detail page) |
| รออนุมัติ | PENDING_APPROVAL | PENDING_APPROVAL |
| รอเผยแพร่ | APPROVED, SCHEDULED, PARTIALLY_PUBLISHED | (use the detail page) |
| เสร็จสิ้น | PUBLISHED, COMPLETED | COMPLETED |

The server decides every drop. If it refuses, the card returns to its original column and the reason is shown.

## Multiple media items
On RECEIVED, one MEDIA_TASK per requested media type is created (`PR-2570-00001-M01`, `-M02`, …), each with its own assignee, due date,
status and versions. The news moves to MEDIA_REVIEW only when every task has a version, and to PENDING_APPROVAL only when every current
version has passed review by someone other than its creator.
