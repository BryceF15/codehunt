const $ = (id) => document.getElementById(id);

async function load() {
  const { settings = {}, stats = {}, outcomes = [] } = await chrome.storage.local.get(["settings", "stats", "outcomes"]);
  $("key").value = settings.apiKey || "";
  $("per").value = String(settings.perQuery || 5);
  $("exh").checked = settings.exhaustive !== false;
  const w = outcomes.filter((o) => o.outcome === "worked").length;
  $("learned").textContent = `${outcomes.length} results recorded (${w} worked) across ${Object.keys(stats).length} sources.`;
}

$("save").addEventListener("click", async () => {
  await chrome.storage.local.set({ settings: { apiKey: $("key").value.trim(), perQuery: Number($("per").value), exhaustive: $("exh").checked } });
  $("saved").hidden = false;
  setTimeout(() => ($("saved").hidden = true), 1500);
});

$("reset").addEventListener("click", async () => {
  await chrome.storage.local.remove(["stats", "outcomes"]);
  await load();
});

load();
