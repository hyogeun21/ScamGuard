export function logAction(run, type, detail = {}) {
  run.actionLog ??= [];
  const event = { sequence: run.actionLog.length + 1, at: new Date().toISOString(), scenarioId: run.scenarioId, type, ...detail };
  run.actionLog.push(event);
  return event;
}
export function readMessage(run, message) {
  run.readMessages ??= [];
  if (!run.readMessages.includes(message.id)) run.readMessages.push(message.id);
  logAction(run, "message_read", { messageId: message.id, title: message.title, sender: message.sender, body: message.body });
}
export function investigationSummary(run) {
  const events = run.actionLog ?? [];
  const ids = type => [...new Set(events.filter(e => e.type === type).map(e => e.questionPath?.join("/") ?? e.messageId ?? e.pageId))];
  return {
    messages: { checked: (run.readMessages ?? []).length > 0, ids: [...(run.readMessages ?? [])] },
    calls: { checked: ids("call_question").length > 0, ids: ids("call_question") },
    computer: { checked: ids("computer_page").length > 0, ids: ids("computer_page") }
  };
}
export function actionSnapshot(run) {
  return JSON.parse(JSON.stringify({ summary: investigationSummary(run), events: run.actionLog ?? [] }));
}
export function downloadActionLog(run) {
  const blob = new Blob([JSON.stringify({ schemaVersion: 1, scenarioId: run.scenarioId, ...actionSnapshot(run) }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = `action_log_case_${run.scenarioId}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
