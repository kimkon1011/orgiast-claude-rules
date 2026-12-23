function _fleetJson_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

// 既存列は動かさず、機械の自己申告列だけを右端へ補う。配列だけで計画できるようにして冪等性を検証可能にする。
function fleetPlanHeaders(headers) {
  const planned = headers.slice();
  FLEET_OPTIONAL_HEADERS_.forEach(function(key) {
    if (fleetFindHeaderIndex(planned, FLEET_HEADERS_[key]) < 0) planned.push(FLEET_HEADERS_[key]);
  });
  return planned;
}

function _fleetEnsureIdentityHeaders_(sheet) {
  const lastColumn = sheet.getLastColumn();
  const headers = lastColumn > 0 ? sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0] : [];
  const oldDelegation = fleetFindHeaderIndex(headers, '委譲率(安いAIへ)');
  if (oldDelegation >= 0) { sheet.getRange(1, oldDelegation + 1).setValue(FLEET_HEADERS_.delegRatio); headers[oldDelegation] = FLEET_HEADERS_.delegRatio; }
  const planned = fleetPlanHeaders(headers);
  if (planned.length > headers.length) {
    if (sheet.getMaxColumns() < planned.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), planned.length - sheet.getMaxColumns());
    sheet.getRange(1, lastColumn + 1, 1, planned.length - headers.length).setValues([planned.slice(headers.length)]);
  }
}

function _fleetSheet_() {
  const properties = PropertiesService.getScriptProperties();
  const id = properties.getProperty('SHEET_ID');
  if (!id) throw new Error('SHEET_ID is not configured');
  const spreadsheet = SpreadsheetApp.openById(id);
  const cachedName = properties.getProperty('SHEET_TAB_NAME');
  if (cachedName) {
    const cachedSheet = spreadsheet.getSheetByName(cachedName);
    if (cachedSheet) return cachedSheet;
  }

  // 新列追加前のシートも発見対象にする。発見後、書き込みロック内で不足列を補う。
  const requiredHeaders = Object.keys(FLEET_HEADERS_).filter(function(key) {
    return FLEET_OPTIONAL_HEADERS_.indexOf(key) < 0;
  }).map(function(key) { return FLEET_HEADERS_[key]; });
  const sheets = spreadsheet.getSheets();
  for (let i = 0; i < sheets.length; i += 1) {
    const sheet = sheets[i];
    const lastColumn = sheet.getLastColumn();
    if (lastColumn < requiredHeaders.length) continue;
    const headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
    if (requiredHeaders.every(function(header) { return fleetFindHeaderIndex(headers, header) >= 0; })) {
      properties.setProperty('SHEET_TAB_NAME', sheet.getName());
      return sheet;
    }
  }
  throw new Error('fleet status tab not found');
}

function _fleetReadSheet_() {
  const properties = PropertiesService.getScriptProperties();
  const id = properties.getProperty('SHEET_ID');
  if (!id) throw new Error('SHEET_ID is not configured');
  const spreadsheet = SpreadsheetApp.openById(id);
  const cachedName = properties.getProperty('SHEET_TAB_NAME');
  const cached = cachedName ? spreadsheet.getSheetByName(cachedName) : null;
  if (cached) return cached;
  const minimum = [FLEET_HEADERS_.selfPc, FLEET_HEADERS_.hostname, FLEET_HEADERS_.reportedAt];
  const sheets = spreadsheet.getSheets();
  for (let i = 0; i < sheets.length; i += 1) {
    const sheet = sheets[i];
    const lastColumn = sheet.getLastColumn();
    if (lastColumn < minimum.length) continue;
    const headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
    if (minimum.every(function(header) { return fleetFindHeaderIndex(headers, header) >= 0; })) return sheet;
  }
  throw new Error('fleet status tab not found');
}

function doPost(e) {
  let payload;
  try {
    payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (error) {
    return _fleetJson_({ ok: false, status: 400, error: 'invalid_json' });
  }
  if (payload && payload.kind === 'install-beacon') return _fleetJson_(receiveInstallBeacon(e, payload));
  const expected = PropertiesService.getScriptProperties().getProperty('FLEET_TOKEN');
  if (!expected || payload.token !== expected) return _fleetJson_({ ok: false, status: 401, error: 'unauthorized' });
  // 旧版の配布先でも読み取り専用の一覧へ着地する。
  if (payload.kind === 'fleet-beacon-list' && payload.deskWatch === 1) return _fleetJson_(deskWatch(payload));
  const labelRequiredKinds = { 'plan-usage': true, extensions: true, 'cloud-login': true, 'cost-improve-heartbeat': true };
  if (labelRequiredKinds[payload.kind] && (typeof payload.label !== 'string' || payload.label.trim() === '')) {
    return _fleetJson_({ ok: false, status: 400, error: 'label_required' });
  }

  // 未知 kind は従来どおり通常点検として扱い、既存クライアントの挙動を変えない。
  // auto-progress / auto-progress-list は tools/auto-progress-watch.mjs（停滞判定・自動再開）と
  // tools/auto-progress-digest.mjs（朝 08:40 の DM）が使う。実体は AutoProgress.gs。
  const handlers = {
    'auto-progress': upsertAutoProgress,
    'auto-progress-list': listAutoProgress,
    'mail-send': sendFleetMail,
    'mail-poll': pollFleetMail,
    'mail-health': describeFleetMailHealth,
    'mail-setup': setupFleetMailTriggers,
    'mail-reply': replyFleetMail,
    'mail-get': getFleetMail,
    'mail-trace': traceFleetMail,
    'mail-sent-status': getFleetMail,
    'mail-alerts': getFleetMailAlerts,
    'mail-seen': seenFleetMail,
    'mail-ack': ackFleetMail,
    'mail-fail': failFleetMail,
    'fleet-beacon': upsertFleetBeacon,
    'fleet-beacon-list': listFleetBeacons,
    'install-beacon-list': listInstallBeacons,
    'plan-usage': upsertPlanUsage,
    'pc-spec': upsertPcInventory,
    'extensions-describe': describeExtensionAudit,
    extensions: replaceExtensionAudit,
    liveness: upsertFleetLiveness,
    'cloud-login': replaceCloudLogins,
    'cloud-project': upsertCloudProjects,
    'cloud-contract': upsertCloudContracts,
    'cloud-describe': describeCloudLedger,
    'ai-cost-summary': upsertAiCostSummary,
    'ai-cost-pending': replaceAiCostPending,
    'ai-cost-describe': describeAiCost,
    'discord-channels': upsertDiscordChannels,
    'discord-describe': describeDiscordChannels,
    'discord-lookup': lookupDiscordChannels,
    'webhooks': upsertWebhookLedger,
    'webhook-lookup': lookupWebhooks,
    'webhook-describe': describeWebhookLedger,
    'manual-columns': ensureManualColumns,
    'ledger-unify': unifyIntoCloudLedger,
    'cost-improve-heartbeat': upsertCostImproveHeartbeat,
    'cost-weekly-heartbeat': upsertCostWeeklyHeartbeat
  };
  try {
    const handler = handlers[payload.kind] || upsertFleetStatus;
    return _fleetJson_(handler(payload));
  } catch (error) {
    return _fleetJson_({ ok: false, status: 500, error: error.message });
  }
}

function doGet(e) {
  const expected = PropertiesService.getScriptProperties().getProperty('FLEET_TOKEN');
  const token = e && e.parameter ? e.parameter.token : '';
  if (!expected || token !== expected) return _fleetJson_({ ok: false, status: 401, error: 'unauthorized' });
  try {
    const sheet = _fleetReadSheet_();
    const lastColumn = sheet.getLastColumn();
    const lastRow = sheet.getLastRow();
    const headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
    const columns = {};
    Object.keys(FLEET_HEADERS_).forEach(function(key) { columns[key] = fleetFindHeaderIndex(headers, FLEET_HEADERS_[key]); });
    const values = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, lastColumn).getDisplayValues() : [];
    const rows = values.map(function(row) {
      const value = function(key) { return columns[key] >= 0 ? (row[columns[key]] || '') : ''; };
      return {
        username: value('osUser'),
        convergenceId: value('convergenceId'),
        platform: value('platform'),
        claudeAccount: value('claudeAccount'),
        syncRepo: value('syncRepo'),
        syncHead: value('syncHead'),
        mainHead: value('mainHead'),
        behindMain: value('behindMain'),
        missingSince: value('missingSince'),
        hookMissing: value('hookMissing'),
        keyMissing: value('keyMissing'),
        convergenceReportedAt: value('convergenceReportedAt'),
        pcName: value('selfPc'), label: value('hostname'), hostname: value('realHostname'), reportedAt: value('reportedAt'), note: value('consistency'),
        interactionLoop: value('interactionLoop'), interactionSelftest: value('interactionSelftest'),
        claudeUsd: value('claudeUsd'), mainModel: value('mainModel'), delegRatio: value('delegRatio'), delegRatioLegacy: value('delegRatioLegacy'), cheapAiUse: value('cheapAiUse'),
        planSevenDayPct: value('planSevenDayPct'), planFiveHourPct: value('planFiveHourPct'), budgetPacePct: value('budgetPacePct'), settingsModel: value('settingsModel'),
        stuckDialogs24h: value('stuckDialogs24h'),
        codexLogin: value('codexLogin'), fable5: value('fable5'), disciplineAlert: value('disciplineAlert'), livenessState: value('livenessState'),
        costLoopRanAt: value('costLoopRanAt'), costLoopStatus: value('costLoopStatus'),
        costWeeklyRanAt: value('costWeeklyRanAt'), costWeeklyStatus: value('costWeeklyStatus'),
        keyserveAuth: value('keyserveAuth'), keyserveStatus: value('keyserveStatus'), keyserveCheckedAt: value('keyserveCheckedAt')
      };
    });
    return _fleetJson_({ ok: true, rows: rows, count: rows.length });
  } catch (error) {
    return _fleetJson_({ ok: false, status: 500, error: error.message });
  }
}

function upsertCostImproveHeartbeat(payload) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, status: 503, error: 'busy' };
  try {
    const sheet = _fleetSheet_();
    _fleetEnsureIdentityHeaders_(sheet);
    const lastColumn = sheet.getLastColumn();
    const lastRow = sheet.getLastRow();
    const headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
    const rows = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, lastColumn).getValues() : [];
    const plan = fleetPlanCostImproveHeartbeat(headers, rows, payload);
    Object.keys(plan.values).forEach(function(columnIndex) {
      sheet.getRange(plan.rowIndex + 2, Number(columnIndex) + 1).setValue(plan.values[columnIndex]);
    });
    return { ok: true, action: 'updated', row: plan.rowIndex + 2 };
  } finally {
    lock.releaseLock();
  }
}

function upsertCostWeeklyHeartbeat(payload) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, status: 503, error: 'busy' };
  try {
    const sheet = _fleetSheet_();
    _fleetEnsureIdentityHeaders_(sheet);
    const lastColumn = sheet.getLastColumn();
    const lastRow = sheet.getLastRow();
    const headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
    const rows = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, lastColumn).getValues() : [];
    const plan = fleetPlanCostWeeklyHeartbeat(headers, rows, payload);
    Object.keys(plan.values).forEach(function(columnIndex) {
      sheet.getRange(plan.rowIndex + 2, Number(columnIndex) + 1).setValue(plan.values[columnIndex]);
    });
    return { ok: true, action: 'updated', row: plan.rowIndex + 2 };
  } finally {
    lock.releaseLock();
  }
}

function upsertFleetStatus(payload) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, status: 503, error: 'busy' };
  try {
    const sheet = _fleetSheet_();
    // 新列の追加失敗は既存の点検書き込みを止めない。fleetPlanUpsert は不足した新列を無視できる。
    try { _fleetEnsureIdentityHeaders_(sheet); } catch (error) { /* 従来列のみで継続 */ }
    const lastColumn = sheet.getLastColumn();
    const lastRow = sheet.getLastRow();
    const headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
    const rows = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, lastColumn).getValues() : [];
    const plan = fleetPlanUpsert(headers, rows, payload);
    const targetRow = plan.rowIndex + 2;
    if (payload.convergenceOnly && FLEET_CONVERGENCE_KEYS_.some(function(key) { return plan.columns[key] < 0; })) throw new Error('convergence headers missing');

    // 自動列だけを個別に書く。A〜Eは追記行でも一切触らない。
    Object.keys(plan.values).forEach(function(columnIndex) {
      sheet.getRange(targetRow, Number(columnIndex) + 1).setValue(plan.values[columnIndex]);
    });
    SpreadsheetApp.flush();
    if (payload.convergenceOnly) {
      const receipt = sheet.getRange(targetRow, 1, 1, lastColumn).getValues()[0];
      if (Object.keys(plan.values).some(function(key) { return String(receipt[Number(key)]) !== String(plan.values[key]); })) throw new Error('convergence read-back mismatch');
    }
    return { ok: true, action: plan.action, row: targetRow, convergence: payload.convergenceOnly ? payload.convergenceId : undefined };
  } finally {
    lock.releaseLock();
  }
}
