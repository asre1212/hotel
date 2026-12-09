# Storage ownership and recovery

Hotel Journal is a static browser app. Its data belongs to the current browser profile and site origin. A different hostname, protocol, browser profile or cleared site storage can appear empty. The app has no owned app-shell service worker; a reload is not an offline-startup guarantee.

## Who writes what

| Data | Owner and durable boundary | Recovery implications |
|---|---|---|
| Hotels and accepted delivery receipts | `assistant-inbox-core.js`: `JournalInbox.saveData` / `accept`, verified readback of `hj.hotels.v1` | Legacy plain hotel arrays remain readable. With receipts, the same key holds the version1 `assistant-local-collection` envelope. Preserve receipts when restoring to avoid accepting the same delivery again. |
| Photo bytes | `index.html`: IndexedDB `hj-photos`, `photos` store | Hotel records contain IDs, not image bytes. Edit cleanup runs after a successful journal save and retains IDs referenced by another hotel or pending Undo. New draft photos are removed on cancellation. |
| Settings and derived suggestion lists | `index.html`: `save` and live settings handlers | These are separate writes, not a transaction with the journal/photo database. Failed settings edits or clears show `Not saved`; the visible field is a draft, while reload reads the previously durable value. |
| Automatic folder backups | `auto-backup.js`, app adapter in `index.html` | Automatic writes go only to an explicitly chosen writable external folder. IndexedDB `journal-external-folder-v1` holds the folder configuration/permission handle, not a second journal backup. |
| Assistant connection/device identity | Assistant connection code | Separate from notebook recovery. Notebook exports omit connection secrets; reconnect through the app if needed. Do not copy private connection material into repository fixtures or reports. |

The app does not have a cross-storage transaction. A failed journal save keeps the editor open and preserves saved photos; retry after addressing browser storage limits. Photo deletion is best-effort cleanup. Do not add direct writes of hotel arrays that bypass `JournalInbox.saveData`, since that would discard receipt compatibility and verified-save behavior.

## Choose the right copy

| Copy | Contents and restore behavior |
|---|---|
| Regular JSON export | Hotels, contacts, brands and delivery receipts. Photo references are IDs only: this file does **not** contain photo image bytes. Import replaces local hotel entries; receipt history is unioned with existing receipts. Existing device photo IDs may resolve on the same origin, but the JSON alone cannot recover images on a fresh device. |
| XLSX export | A tabular view for reading/sharing. It is not an importable recovery backup and omits image bytes and delivery receipts. |
| Automatic folder file | Version1 `local-auto-backup` envelope with hotels, receipts and referenced image bytes captured on that device. Exact serialized payload digest is checked before normalization, confirmation or application. Restoration remaps photo IDs; malformed or mismatched digests do not apply. Use the Auto Backup panel's restore-file option for these files, rather than the regular JSON import. |
| GitHub Gist sync | Hotels, receipt history and brands; no photo image bytes. Pull replaces hotel entries. Sync compares timestamps to choose a whole copy; it is not a per-entry conflict merge. Keep a separate export before choosing a direction. |

Automatic folder writes require browser support and permission. If local restore succeeds but folder metadata/permission is unavailable, the panel reports **Backup restored** plus a folder warning: the local restore succeeded, while the external copy needs attention. Reconnect only when you want automatic folder writes to resume. Selecting a valid local restore file does not itself require choosing a folder.

## Recover without making the situation worse

1. Keep any working tab/profile open. Record the app URL and preserve an export before replacing data, clearing storage or choosing a sync direction. Keep backup files private.
2. For a failed edit/save, keep the form open. Free browser storage without deleting this site's data, then retry Save. Closing the form discards its uncommitted draft under the existing behavior; it does not save automatically.
3. For a failed settings edit/clear, `Not saved` means the displayed draft did not persist. Retry the edit when storage is writable, or reload to recover the prior saved field value. Reload also discards other uncommitted drafts.
4. For a regular JSON import failure, the import sheet stays open for correction/retry. A selected file only fills the input; Import applies it. Verify the replacement choice before importing. A newer selection or closed sheet invalidates an older in-flight file read.
5. For automatic recovery, select a known-good automatic file in Auto Backup and review confirmation. Verification failure leaves the current notebook intact. Keep both external slots; do not hand-edit the digest or delete the other copy to force acceptance.
6. After restoration, inspect entries, contacts, photos and receipt-related delivery state before making a new external copy or choosing Push/Pull. A Gist copy or regular JSON file cannot recreate missing image bytes.

A malformed current local collection can prevent verified writes (including ordinary import) because the app refuses to silently discard unreadable receipt history. There is no general repair/reset tool in this review. Preserve the original browser storage and files, and seek a recovery procedure before clearing site data; do not describe ordinary import as a universal corruption repair.

## Code rollback is separate from data recovery

A maintainer can revert the relevant application commit on a new branch, run the affected local tests, review the resulting diff and publish through the normal PR process. Do not reset the default branch or change backup payload versions to roll back code. These review changes retain existing native/automatic data formats; reverting code will not reconstruct deleted browser data, photos or an overwritten cloud copy. Keep a compatible export/external backup and verify the restored app against synthetic copies first. Deployment and production rollback were not performed or verified by this review.

## Local verification

Use synthetic data and a loopback server via the existing tests. `CHROMIUM_PATH` selects an installed Chromium executable. Useful focused commands:

```sh
node tests/settings-save-ui.test.cjs
node tests/save-failure-ui.test.cjs
node tests/shared-photo-ui.test.cjs
node tests/import-photo-lifecycle-ui.test.cjs
node tests/restore-file-recovery-ui.test.cjs
node --test tests/auto-backup.test.cjs tests/auto-backup-folder.test.cjs
```

These are controlled browser/fixture checks, not physical iPhone, native Files, production Gist, assistive-technology or Microsoft Excel certification.
