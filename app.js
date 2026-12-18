import { convertReviewedFiles, reviewedFilename } from "./converter.js";
import { listFolderTextFiles, removeProcessedFiles, snapshotFolderFiles } from "./folder.js";
import { createZip } from "./zip.js";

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
const folderInput = document.querySelector("#folder-input");
const sourceTitle = document.querySelector("#source-title");
const sourceSummary = document.querySelector("#source-summary");
const sourceList = document.querySelector("#source-list");
const chooseSource = document.querySelector("#choose-source");
const refreshSource = document.querySelector("#refresh-source");
const notice = document.querySelector("#notice");
const downloadHint = document.querySelector("#download-hint");
const convertButton = document.querySelector("#convert");
const convertLabel = document.querySelector("#convert-label");

const localSource = document.body.dataset.source === "server";
const canSaveFile = typeof window.showSaveFilePicker === "function";
const canOpenWritableFolder = canSaveFile && typeof window.showDirectoryPicker === "function";
const selectedFiles = [];
let sourceFiles = [];
let sourceDirectory = null;
let mode = "upload";
let loadingSource = false;
let converting = false;

if (localSource) {
  sourceTitle.textContent = "translated_reviewed/";
  chooseSource.hidden = true;
  refreshSource.hidden = false;
}

function showNotice(message = "", error = false) {
  notice.hidden = !message;
  notice.classList.toggle("is-error", error);
  notice.textContent = message;
}

function updateControls() {
  const count = mode === "upload" ? selectedFiles.length : sourceFiles.length;
  const cleanup = cleanupEnabled();
  convertButton.disabled = converting || !count || (mode === "source" && loadingSource);
  convertButton.classList.toggle("is-cleanup", cleanup);
  convertLabel.textContent = converting ? "Working…" : cleanup ? "Save & delete sources" : "Convert & download";
  if (cleanup) {
    downloadHint.textContent = "Deletes converted .txt files after saving.";
  } else if (mode === "source" && !(localSource ? canSaveFile : canOpenWritableFolder)) {
    downloadHint.textContent = "Source cleanup requires browser file access.";
  } else {
    downloadHint.textContent = count === 1 ? "Downloads as an SSF text file." : "Multiple files download as a ZIP.";
  }
  uploadTab.disabled = sourceTab.disabled = converting;
  dropZone.disabled = clearFiles.disabled = converting;
  chooseSource.disabled = converting || loadingSource;
  refreshSource.disabled = converting || loadingSource;
  for (const button of fileList.querySelectorAll("button")) {
    button.disabled = converting;
  }
}

function cleanupEnabled() {
  return mode === "source" && (localSource ? canSaveFile : Boolean(sourceDirectory));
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
    loadingSource = false;
    renderSourceList(sourceFiles);
  }
}

async function loadWritableFolder(directory) {
  loadingSource = true;
  sourceTitle.textContent = directory.name;
  sourceSummary.textContent = "Checking the source folder…";
  updateControls();
  try {
    const files = await listFolderTextFiles(directory);
    sourceDirectory = directory;
    sourceFiles = files;
    const count = files.length;
    sourceSummary.textContent = count
      ? `${count} .txt ${count === 1 ? "file" : "files"} ready to convert.`
      : "No .txt files found in this folder.";
  } catch {
    sourceDirectory = null;
    sourceFiles = [];
    sourceSummary.textContent = "Could not read this folder. Choose it again to grant access.";
  } finally {
    loadingSource = false;
    refreshSource.hidden = !sourceDirectory;
    renderSourceList(sourceFiles.map(file => file.name));
  }
}

function renderSourceList(names) {
  sourceList.replaceChildren(...names.map(fileRow));
  sourceList.hidden = names.length === 0;
  updateControls();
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
  if (!isUpload && localSource) loadSource();
}

function outputFilename(response) {
  const disposition = response.headers.get("Content-Disposition") || "";
  const utf8Filename = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utf8Filename) return decodeURIComponent(utf8Filename[1]);
  return /filename="([^"]+)"/i.exec(disposition)?.[1] || "ssf_output.txt";
}

async function createOutput(cleanup) {
  if (mode === "source" && localSource) {
    const response = await fetch("/api/convert-source", {
      method: "POST",
      headers: cleanup ? { "Content-Type": "application/json", "X-SSF-Prepare-Cleanup": "1" } : {},
      body: cleanup ? JSON.stringify({ files: sourceFiles }) : undefined,
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || "Conversion failed. Try again.");
    }
    return {
      filename: outputFilename(response),
      contents: await response.blob(),
      token: response.headers.get("X-SSF-Cleanup-Token"),
    };
  }
  const snapshots = cleanup ? await snapshotFolderFiles(sourceFiles) : [];
  const inputs = cleanup ? snapshots.map(entry => entry.file) : mode === "upload" ? selectedFiles : sourceFiles;
  const files = await convertReviewedFiles(inputs);
  if (files.length === 1) {
    return {
      filename: files[0].name,
      contents: new Blob([files[0].content], { type: "text/plain;charset=utf-8" }),
      snapshots,
    };
  }
  return { filename: "ssf_output.zip", contents: createZip(files), snapshots };
}

function downloadOutput({ filename, contents }) {
  const url = URL.createObjectURL(contents);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  showNotice(`Downloading ${filename}`);
}

async function chooseOutputFile() {
  const single = sourceFiles.length === 1;
  const inputName = localSource ? sourceFiles[0].split("/").pop() : sourceFiles[0].handle.name;
  const handle = await window.showSaveFilePicker({
    startIn: "downloads",
    suggestedName: single ? reviewedFilename(inputName) : "ssf_output.zip",
    types: single
      ? [{ description: "SSF text", accept: { "text/plain": [".txt"] } }]
      : [{ description: "ZIP archive", accept: { "application/zip": [".zip"] } }],
  });
  // The server lists names without native handles, so compare the chosen basename.
  const nameKey = name => name.normalize("NFC").toLowerCase();
  for (const file of sourceFiles) {
    const matchesSource = localSource
      ? nameKey(file.split("/").pop()) === nameKey(handle.name)
      : await file.handle.isSameEntry(handle);
    if (matchesSource) {
      throw new Error("Choose a different output file to preserve the source until conversion is complete.");
    }
  }
  return handle;
}

async function finishCleanup(output) {
  if (!localSource) return removeProcessedFiles(output.snapshots);
  if (!output.token) throw new Error("Source cleanup is unavailable.");
  const response = await fetch("/api/cleanup-source", {
    method: "POST",
    headers: { "X-SSF-Cleanup-Token": output.token },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Source cleanup failed.");
  return result;
}

async function convert() {
  converting = true;
  const cleanup = cleanupEnabled();
  let savedFilename;
  showNotice();
  updateControls();
  try {
    // The browser requires opening the save dialog during the click gesture.
    const destination = cleanup ? await chooseOutputFile() : null;
    const output = await createOutput(cleanup);
    if (!destination) {
      downloadOutput(output);
      return;
    }
    const stream = await destination.createWritable();
    try {
      await stream.write(output.contents);
      await stream.close();
    } catch (error) {
      await stream.abort().catch(() => {});
      throw error;
    }
    savedFilename = destination.name;
    const { deleted, retained } = await finishCleanup(output);
    const result = `Saved ${savedFilename}. Deleted ${deleted} source ${deleted === 1 ? "file" : "files"}.`;
    showNotice(retained ? `${result} Cleanup skipped ${retained} that changed or could not be removed.` : result, retained > 0);
  } catch (error) {
    if (savedFilename) {
      showNotice(`Saved ${savedFilename}. ${error.message || "Could not complete source cleanup."}`, true);
    } else if (error.name === "AbortError") {
      showNotice("Save canceled.");
    } else {
      showNotice(error.message || "Could not download the output. Try again.", true);
    }
  } finally {
    converting = false;
    if (savedFilename && localSource) await loadSource();
    else if (savedFilename && sourceDirectory) await loadWritableFolder(sourceDirectory);
    else updateControls();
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
  if (localSource) loadSource();
  else if (sourceDirectory) loadWritableFolder(sourceDirectory);
});
chooseSource.addEventListener("click", async () => {
  if (!canOpenWritableFolder) {
    folderInput.click();
    return;
  }
  try {
    const directory = await window.showDirectoryPicker({ mode: "readwrite" });
    showNotice();
    await loadWritableFolder(directory);
  } catch (error) {
    if (error.name !== "AbortError") showNotice("Could not open the folder with write access.", true);
  }
});
folderInput.addEventListener("change", () => {
  const files = Array.from(folderInput.files);
  if (!files.length) return;
  const folderName = files[0].webkitRelativePath.split("/")[0];
  sourceFiles = files.filter(file => /\.txt$/i.test(file.name));
  sourceTitle.textContent = folderName || "Selected folder";
  const count = sourceFiles.length;
  sourceSummary.textContent = count
    ? `${count} .txt ${count === 1 ? "file" : "files"} ready to convert.`
    : "No .txt files found in this folder.";
  showNotice();
  renderSourceList(sourceFiles.map(file => file.webkitRelativePath || file.name));
  folderInput.value = "";
});
convertButton.addEventListener("click", convert);
