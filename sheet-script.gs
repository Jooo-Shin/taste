const TASTE_TAB = 'Taste votes';
const TASTE_COLUMNS = ['id', 'round', 'n', 'vote', 'why', 'note', 'ts', 'deleted'];
const IMAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}_[1-9][0-9]*\.jpg$/;
const IMAGE_LIST_TTL = 300;

function connectTasteSheet() {
  const properties = PropertiesService.getScriptProperties();
  if (!properties.getProperty('SHEET_ID') && !properties.getProperty('TASTE_SPREADSHEET_ID')) {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    if (!book) throw new Error('Set the SHEET_ID script property first');
    properties.setProperty('SHEET_ID', book.getId());
  }
  if (!properties.getProperty('TASTE_SYNC_KEY')) {
    properties.setProperty('TASTE_SYNC_KEY', Utilities.getUuid());
  }
}

function doGet(e) {
  const action = e?.parameter?.action;
  if (action === 'list' || action === 'items') {
    try {
      const folderId = PropertiesService.getScriptProperties().getProperty('IMAGES_FOLDER_ID');
      if (!folderId) throw new Error('Set the IMAGES_FOLDER_ID script property');
      if (action === 'list') return tasteJson(tasteImageList(folderId));
      const files = tasteImageFolder(folderId).getFilesByName('items.app.json');
      if (!files.hasNext()) throw new Error('items.app.json is missing');
      const file = files.next();
      if (files.hasNext()) throw new Error('More than one items.app.json exists');
      return ContentService.createTextOutput(file.getBlob().getDataAsString('UTF-8'))
        .setMimeType(ContentService.MimeType.JSON);
    } catch (error) {
      return tasteJson({ ok: false, error: error.message });
    }
  }
  return withTasteSheet(e, function (sheet) {
    return { ok: true, rows: tasteRows(sheet) };
  });
}

function tasteImageFolder(folderId) {
  const folder = DriveApp.getFolderById(folderId);
  if (folder.getName() !== 'taste-app-images') throw new Error('Select the taste-app-images folder');
  return folder;
}

function tasteImageList(folderId) {
  const cache = CacheService.getScriptCache();
  const key = 'taste-images:' + folderId;
  const index = cache.get(key);
  if (index) {
    const keys = JSON.parse(index);
    if (!keys.length) return {};
    const pages = cache.getAll(keys);
    if (keys.every(function (page) { return typeof pages[page] === 'string'; })) {
      const list = Object.create(null);
      keys.forEach(function (page) { Object.assign(list, JSON.parse(pages[page])); });
      return list;
    }
  }

  // DriveApp's iterator reads Drive pages. Store the resulting map in smaller cache entries.
  const files = tasteImageFolder(folderId).getFilesByType('image/jpeg');
  const list = Object.create(null);
  while (files.hasNext()) {
    const file = files.next();
    const name = file.getName();
    if (!IMAGE_NAME.test(name)) continue;
    if (list[name]) throw new Error('Duplicate JPEG filename in taste-app-images');
    list[name] = file.getId();
  }

  const generation = key + ':' + Utilities.getUuid() + ':';
  const pages = {};
  let page = [];
  let size = 2;
  Object.entries(list).forEach(function (entry) {
    const pair = JSON.stringify(entry[0]) + ':' + JSON.stringify(entry[1]);
    if (size + pair.length + 1 > 80000) {
      pages[generation + Object.keys(pages).length] = '{' + page.join(',') + '}';
      page = [];
      size = 2;
    }
    page.push(pair);
    size += pair.length + 1;
  });
  if (page.length) pages[generation + Object.keys(pages).length] = '{' + page.join(',') + '}';
  const keys = Object.keys(pages);
  if (keys.length) cache.putAll(pages, IMAGE_LIST_TTL);
  cache.put(key, JSON.stringify(keys), IMAGE_LIST_TTL);
  return list;
}

function doPost(e) {
  return withTasteSheet(e, function (sheet) {
    const incoming = JSON.parse(e.postData.contents).votes;
    if (!Array.isArray(incoming) || incoming.length > 100 ||
        incoming.some(function (row) { return !validTasteRow(row); })) {
      throw new Error('Invalid votes');
    }
    const byId = new Map(tasteRows(sheet).map(function (row, index) {
      return [row.id, { row: row, index: index + 2 }];
    }));
    const start = sheet.getLastRow() + 1;
    let next = start;
    const changes = new Map();
    incoming.forEach(function (row) {
      const previous = byId.get(row.id);
      if (previous && !newerTasteRow(row, previous.row)) return;
      const index = previous ? previous.index : next++;
      byId.set(row.id, { row: row, index: index });
      changes.set(index, TASTE_COLUMNS.map(function (field) {
        if (field === 'deleted') return row.deleted === true;
        if (field === 'why' || field === 'note') return escapeTasteText(row[field]);
        return row[field];
      }));
    });
    const appended = [];
    changes.forEach(function (values, index) {
      if (index < start) sheet.getRange(index, 1, 1, TASTE_COLUMNS.length).setValues([values]);
      else appended[index - start] = values;
    });
    if (appended.length) {
      const needed = start + appended.length - 1 - sheet.getMaxRows();
      if (needed > 0) sheet.insertRowsAfter(sheet.getMaxRows(), needed);
      sheet.getRange(start, 1, appended.length, TASTE_COLUMNS.length).setValues(appended);
    }
    return { ok: true, rows: incoming.map(function (row) { return byId.get(row.id).row; }) };
  });
}

function withTasteSheet(e, operation) {
  const properties = PropertiesService.getScriptProperties();
  const key = properties.getProperty('TASTE_SYNC_KEY');
  const spreadsheetId = properties.getProperty('SHEET_ID') || properties.getProperty('TASTE_SPREADSHEET_ID');
  if (!key || !spreadsheetId || e?.parameter?.key !== key) {
    return tasteJson({ ok: false, error: 'Invalid Sheet connection' });
  }
  const lock = LockService.getScriptLock();
  let locked = false;
  try {
    lock.waitLock(10000);
    locked = true;
    const book = SpreadsheetApp.openById(spreadsheetId);
    const sheet = book.getSheetByName(TASTE_TAB) || book.insertSheet(TASTE_TAB);
    const header = sheet.getRange(1, 1, 1, TASTE_COLUMNS.length);
    if (sheet.getLastRow() === 0) header.setValues([TASTE_COLUMNS]);
    else if (header.getValues()[0].join('|') !== TASTE_COLUMNS.join('|')) {
      throw new Error('Unexpected Taste votes header');
    }
    const result = operation(sheet);
    SpreadsheetApp.flush();
    return tasteJson(result);
  } catch (error) {
    return tasteJson({ ok: false, error: error.message });
  } finally {
    if (locked) lock.releaseLock();
  }
}

function tasteRows(sheet) {
  const count = sheet.getLastRow() - 1;
  if (!count) return [];
  return sheet.getRange(2, 1, count, TASTE_COLUMNS.length).getValues().map(function (cells) {
    return {
      id: String(cells[0]), round: String(cells[1]), n: cells[2], vote: String(cells[3]),
      why: unescapeTasteText(cells[4]), note: unescapeTasteText(cells[5]),
      ts: cells[6], deleted: cells[7] === true
    };
  });
}

function validTasteRow(row) {
  return row && typeof row.round === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(row.round) &&
    Number.isSafeInteger(row.n) && row.n > 0 && row.id === row.round + '_' + row.n &&
    Number.isSafeInteger(row.ts) && row.ts >= 0 &&
    (row.deleted === true ? row.vote === '' : ['like', 'dislike', 'best'].includes(row.vote)) &&
    typeof row.why === 'string' && typeof row.note === 'string';
}

function newerTasteRow(row, previous) {
  return row.ts > previous.ts || (row.ts === previous.ts && row.deleted === true && !previous.deleted);
}

function escapeTasteText(value) {
  // Protect formula-like text and preserve leading apostrophes across a Sheet round trip.
  return /^[\s=+\-@'\u200b]/.test(value) ? '\u200b' + value : value;
}

function unescapeTasteText(value) {
  return String(value).replace(/^\u200b/, '');
}

function tasteJson(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
