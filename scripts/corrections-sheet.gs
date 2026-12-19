/* Rent it! corrections → a Google Sheet
   Every correction someone saves on the map arrives here as one new row. Only you can see the Sheet.

   Set up (once, about 10 minutes):
   1. Make a new Google Sheet (sheets.new). Name it "Rent it corrections".
   2. In the Sheet: Extensions → Apps Script. Delete what's there, paste this whole file, click Save.
   3. Deploy → New deployment → the gear next to "Select type" → Web app.
        Execute as: Me.   Who has access: Anyone.   Click Deploy.
      Google asks you to authorize: pick your account → Advanced → "Go to … (unsafe)" → Allow.
      ("Unsafe" only means Google hasn't reviewed your own script. It can only touch this one Sheet.)
   4. Copy the Web app URL (ends in /exec) and paste it in index.html as SHEET (STEP 11).
   If you change this script later: Deploy → Manage deployments → pencil → Version: New version → Deploy.
   The URL stays the same.

   The URL is public (it's in the page), but all it can do is add a row. It can't read or change anything. */

const COLUMNS = ['received', 'id', 'action', 'address', 'sbl', 'beds', 'status', 'rent', 'includes', 'winter', 'lease', 'year', 'how', 'note', 'saved'];
const HEADERS = ['Received', 'ID', 'Action', 'Address', 'Parcel ID', 'Bedrooms', 'Who lives there', 'Rent, whole house ($/mo)',
  'Rent includes', 'Winter bills ($/mo)', 'Lease', 'School year', 'How they know', 'Notes', 'Saved on device'];

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);                                    // two at once can't overwrite each other
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(HEADERS); sheet.setFrozenRows(1);
      sheet.getRange('B:O').setNumberFormat('@');           // plain text, so parcel IDs keep their leading zeros and "2026-27" isn't a date
    }
    let d;
    try { d = JSON.parse(e.postData.contents); } catch (err) { return reply('not json'); }
    if (d.website) return reply('ok');                       // bot trap: people never see this box
    if (!/^[\w-]{8,40}$/.test(d.id || '') || !/^[\w.-]{1,30}$/.test(d.sbl || '') || !['saved', 'removed'].includes(d.action)) return reply('bad');
    if (sheet.createTextFinder(d.id).matchEntireCell(true).findNext()) return reply('already have it');   // a retry of one we got
    // Short text only, and never let a cell start like a formula (=, +, -, @)
    const clean = v => String(Array.isArray(v) ? v.join(', ') : v == null ? '' : v).slice(0, 300).replace(/^[=+\-@]/, "'$&");
    sheet.appendRow(COLUMNS.map(k => k === 'received' ? new Date() : clean(d[k])));
    return reply('ok');
  } finally {
    lock.releaseLock();
  }
}

const reply = text => ContentService.createTextOutput(text);
