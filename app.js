"use strict";

const uploadTab = document.querySelector("#upload-tab");
const sourceTab = document.querySelector("#source-tab");
const uploadPanel = document.querySelector("#upload-panel");
const sourcePanel = document.querySelector("#source-panel");
const input = document.querySelector("#file-input");
const dropZone = document.querySelector("#drop-zone");
const fileSelection = document.querySelector("#file-selection");
const selectionCount = document.querySelector("#selection-count");
const fileList = document.querySelector("#file-list");
const clearFiles = document.querySelector("#clear-files");
const sourceSummary = document.querySelector("#source-summary");
const sourceList = document.querySelector("#source-list");
const refreshSource = document.querySelector("#refresh-source");
const notice = document.querySelector("#notice");
const downloadHint = document.querySelector("#download-hint");
const convertButton = document.querySelector("#convert");
const convertLabel = document.querySelector("#convert-label");

const selectedFiles = [];
let sourceFiles = [];
let mode = "upload";
let loadingSource = false;
let converting = false;

function showNotice(message = "", error = false) {
  notice.hidden = !message;
  notice.classList.toggle("is-error", error);
  notice.textContent = message;
}

function updateControls() {
  const count = mode === "upload" ? selectedFiles.length : sourceFiles.length;
  convertButton.disabled = converting || !count || (mode === "source" && loadingSource);
  convertLabel.textContent = converting ? "Converting…" : "Convert & download";
  downloadHint.textContent = count === 1 ? "Downloads as an SSF text file." : "Multiple files download as a ZIP.";
  uploadTab.disabled = sourceTab.disabled = converting;
  dropZone.disabled = clearFiles.disabled = converting;
  refreshSource.disabled = converting || loadingSource;
  for (const button of fileList.querySelectorAll("button")) {
    button.disabled = converting;
  }
}

function fileRow(name) {
  const row = document.createElement("li");
  const icon = document.createElement("span");
  icon.className = "icon icon-file";
  icon.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.className = "file-name";
  label.textContent = name;
  row.append(icon, label);
  return row;
}

function renderUploads() {
  fileSelection.hidden = selectedFiles.length === 0;
  selectionCount.textContent = `${selectedFiles.length} ${selectedFiles.length === 1 ? "file" : "files"} selected`;
  fileList.replaceChildren(...selectedFiles.map((file, index) => {
    const row = fileRow(file.name);
    const remove = document.createElement("button");
    remove.className = "remove-file";
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove ${file.name}`);
    remove.addEventListener("click", () => {
      selectedFiles.splice(index, 1);
      showNotice();
      renderUploads();
      const buttons = fileList.querySelectorAll("button");
      (buttons[index] || buttons[index - 1] || dropZone).focus();
    });
    row.append(remove);
    return row;
  }));
  updateControls();
}

function addFiles(files) {
  if (converting) return;
  let invalidFile = false;
  for (const file of files) {
    if (!/\.txt$/i.test(file.name)) {
      invalidFile = true;
      continue;
    }
    selectedFiles.push(file);
  }
  showNotice(invalidFile ? "Choose files with a .txt extension." : "", invalidFile);
  renderUploads();
}

async function loadSource() {
  if (loadingSource) return;
  loadingSource = true;
  sourceSummary.textContent = "Checking the source folder…";
  updateControls();
  try {
    const response = await fetch("/api/source");
    if (!response.ok) throw new Error();
    const contents = await response.json();
    sourceFiles = contents.files;
    const count = sourceFiles.length;
    sourceSummary.textContent = count
      ? `${count} .txt ${count === 1 ? "file" : "files"} ready to convert.`
      : "Add .txt files to this folder, then refresh the list.";
  } catch {
    sourceFiles = [];
    sourceSummary.textContent = "Could not read the source folder. Try refreshing the list.";
  } finally {
    sourceList.replaceChildren(...sourceFiles.map(fileRow));
    sourceList.hidden = sourceFiles.length === 0;
    loadingSource = false;
    updateControls();
  }
}

function selectTab(tab) {
  mode = tab === uploadTab ? "upload" : "source";
  const isUpload = mode === "upload";
  uploadTab.setAttribute("aria-selected", isUpload);
  sourceTab.setAttribute("aria-selected", !isUpload);
  uploadTab.tabIndex = isUpload ? 0 : -1;
  sourceTab.tabIndex = isUpload ? -1 : 0;
  uploadPanel.hidden = !isUpload;
  sourcePanel.hidden = isUpload;
  showNotice();
  updateControls();
  if (!isUpload) loadSource();
}

function outputFilename(response) {
  const disposition = response.headers.get("Content-Disposition") || "";
  const utf8Filename = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utf8Filename) return decodeURIComponent(utf8Filename[1]);
  return /filename="([^"]+)"/i.exec(disposition)?.[1] || "ssf_output.txt";
}

async function convert() {
  converting = true;
  showNotice();
  updateControls();
  try {
    const form = new FormData();
    for (const file of selectedFiles) form.append("files", file);
    const upload = mode === "upload";
    const response = await fetch(upload ? "/api/convert" : "/api/convert-source", {
      method: "POST",
      body: upload ? form : undefined,
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      showNotice(result.error || "Conversion failed. Try again.", true);
      return;
    }
    const filename = outputFilename(response);
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    showNotice(`Downloading ${filename}`);
  } catch {
    showNotice("Could not download the output. Check that the converter is running and try again.", true);
  } finally {
    converting = false;
    updateControls();
  }
}

for (const tab of [uploadTab, sourceTab]) {
  tab.addEventListener("click", () => selectTab(tab));
  tab.addEventListener("keydown", event => {
    const tabs = { Home: uploadTab, End: sourceTab, ArrowLeft: tab === uploadTab ? sourceTab : uploadTab };
    tabs.ArrowRight = tabs.ArrowLeft;
    const next = tabs[event.key];
    if (!next) return;
    event.preventDefault();
    selectTab(next);
    next.focus();
  });
}

dropZone.addEventListener("click", () => input.click());
input.addEventListener("change", () => {
  addFiles(input.files);
  input.value = "";
});
for (const eventName of ["dragenter", "dragover"]) {
  dropZone.addEventListener(eventName, event => {
    event.preventDefault();
    event.dataTransfer.dropEffect = converting ? "none" : "copy";
    dropZone.classList.toggle("is-dragging", !converting);
  });
}
dropZone.addEventListener("dragleave", event => {
  if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove("is-dragging");
});
dropZone.addEventListener("drop", event => {
  event.preventDefault();
  dropZone.classList.remove("is-dragging");
  addFiles(event.dataTransfer.files);
});
clearFiles.addEventListener("click", () => {
  selectedFiles.length = 0;
  showNotice();
  renderUploads();
  dropZone.focus();
});
refreshSource.addEventListener("click", () => {
  showNotice();
  loadSource();
});
convertButton.addEventListener("click", convert);
