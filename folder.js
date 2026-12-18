export async function listFolderTextFiles(directory) {
  const files = [];

  async function list(currentDirectory, prefix) {
    for await (const [name, handle] of currentDirectory.entries()) {
      const relativeName = `${prefix}${name}`;
      if (handle.kind === "directory") {
        await list(handle, `${relativeName}/`);
      } else if (handle.kind === "file" && /\.txt$/i.test(name)) {
        files.push({ name: relativeName, directory: currentDirectory, handle });
      }
    }
  }

  await list(directory, "");
  return files.sort((first, second) => first.name.localeCompare(second.name));
}

async function sha256(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function snapshotFolderFiles(entries) {
  const snapshots = [];

  for (const entry of entries) {
    const original = await entry.handle.getFile();
    const contents = await original.arrayBuffer();
    const fingerprint = {
      size: original.size,
      lastModified: original.lastModified,
      sha256: await sha256(contents),
    };
    // Convert the same bytes used for the fingerprint, even if the source changes.
    const file = new File([contents], original.name, {
      type: original.type,
      lastModified: original.lastModified,
    });
    snapshots.push({ ...entry, file, fingerprint });
  }

  return snapshots;
}

function matchesMetadata(file, fingerprint) {
  return file.size === fingerprint.size && file.lastModified === fingerprint.lastModified;
}

export async function removeProcessedFiles(snapshots) {
  let deleted = 0;

  for (const { directory, handle, fingerprint } of snapshots) {
    try {
      const current = await directory.getFileHandle(handle.name);
      if (!(await handle.isSameEntry(current))) continue;

      const file = await current.getFile();
      if (!matchesMetadata(file, fingerprint) || await sha256(await file.arrayBuffer()) !== fingerprint.sha256) {
        continue;
      }

      // Check the entry again after reading and hashing its data.
      const latest = await directory.getFileHandle(handle.name);
      if (!(await handle.isSameEntry(latest)) || !matchesMetadata(await latest.getFile(), fingerprint)) {
        continue;
      }

      await directory.removeEntry(handle.name);
      deleted += 1;
    } catch {
      // A missing, unreadable, or locked file does not block the rest of the batch.
    }
  }

  return { deleted, retained: snapshots.length - deleted };
}
