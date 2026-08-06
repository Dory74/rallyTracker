import rawEntries from './assets/diary_entries.json';

const TEAM_MEMBERS = ['Adam', 'Ari', 'Blake Smith', 'Zac'];
const DEFAULT_OWNER = 'Blake Smith';

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_IMAGES_PER_ENTRY = 8;

const form = document.getElementById('entry-form');
const idInput = document.getElementById('entry-id');
const ownerSelect = document.getElementById('entry-owner');
const dateInput = document.getElementById('location-date');
const timeInput = document.getElementById('location-time');
const addressInput = document.getElementById('location-address');
const latInput = document.getElementById('location-lat');
const lngInput = document.getElementById('location-lng');
const notesInput = document.getElementById('location-notes');
const imageInput = document.getElementById('location-image');
const locationStatus = document.getElementById('location-status');
const output = document.getElementById('entry-output');
const refreshLocationButton = document.getElementById('refresh-location');
const appendEntryButton = document.getElementById('append-entry');
const copyEntryButton = document.getElementById('copy-entry');
const downloadEntryButton = document.getElementById('download-entry');

function padDatePart(value) {
  return String(value).padStart(2, '0');
}

function getNextEntryId() {
  let highestId = 0;

  for (let i = 0; i < rawEntries.length; i += 1) {
    const entryId = Number(rawEntries[i].id);

    if (Number.isFinite(entryId) && entryId > highestId) {
      highestId = entryId;
    }
  }

  return highestId + 1;
}

function getLocalDateValue(date) {
  return [
    date.getFullYear(),
    padDatePart(date.getMonth() + 1),
    padDatePart(date.getDate()),
  ].join('-');
}

function getLocalTimeValue(date) {
  return [
    padDatePart(date.getHours()),
    padDatePart(date.getMinutes()),
  ].join(':');
}

function splitLines(value) {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function buildEntry() {
  return {
    id: Number(idInput.value),
    locationAddress: addressInput.value.trim(),
    locationLat: Number(latInput.value),
    locationLng: Number(lngInput.value),
    locationDate: dateInput.value,
    locationTime: timeInput.value,
    locationNotes: splitLines(notesInput.value),
    locationImage: [],
    entryOwner: ownerSelect.value,
  };
}

function readFileAsBase64(file) {
  return new Promise((resolvePromise, rejectPromise) => {
    const reader = new FileReader();

    reader.onload = () => {
      const base64 = String(reader.result).split(',')[1] ?? '';
      resolvePromise(base64);
    };
    reader.onerror = () => {
      rejectPromise(new Error(`Could not read "${file.name}" (${reader.error?.message || 'unknown file read error'}).`));
    };
    reader.readAsDataURL(file);
  });
}

async function uploadEntryImages(entry) {
  const files = Array.from(imageInput.files || []);

  if (files.length === 0) {
    return [];
  }

  if (files.length > MAX_IMAGES_PER_ENTRY) {
    throw new Error(`${files.length} photos selected, but the max is ${MAX_IMAGES_PER_ENTRY} per entry. Remove some and try again.`);
  }

  for (const file of files) {
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      throw new Error(`"${file.name}" is a "${file.type || 'unknown'}" file. Only JPEG, PNG, WEBP, and GIF photos are allowed.`);
    }

    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error(`"${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)}MB, over the ${MAX_IMAGE_BYTES / (1024 * 1024)}MB limit per photo.`);
    }
  }

  setLocationStatus(`Reading ${files.length} photo${files.length > 1 ? 's' : ''}...`);

  let images;
  try {
    images = await Promise.all(
      files.map(async (file) => ({
        filename: file.name,
        mimeType: file.type,
        data: await readFileAsBase64(file),
      }))
    );
  } catch (readError) {
    throw new Error(`Failed to read photos before upload: ${readError.message}`);
  }

  setLocationStatus(`Uploading ${files.length} photo${files.length > 1 ? 's' : ''}...`);

  let response;
  try {
    response = await fetch('/api/diary-entry-images', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        entryId: entry.id,
        locationDate: entry.locationDate,
        locationTime: entry.locationTime,
        images,
      }),
    });
  } catch (networkError) {
    throw new Error(`Photo upload request failed: ${networkError.message}. Is the dev server running?`);
  }

  let result;
  try {
    result = await response.json();
  } catch (parseError) {
    throw new Error(`Photo upload returned an unreadable response (status ${response.status}).`);
  }

  if (!response.ok) {
    const savedNote = Array.isArray(result.savedFiles) && result.savedFiles.length > 0
      ? ` ${result.savedFiles.length} of ${files.length} photo(s) were saved before the failure: ${result.savedFiles.join(', ')}.`
      : '';
    throw new Error(`Photo upload failed (status ${response.status}): ${result.error || 'unknown server error'}.${savedNote}`);
  }

  return result.images;
}

function validateEntry(entry) {
  if (!Number.isInteger(entry.id) || entry.id < 1) {
    return 'ID must be a positive whole number.';
  }

  if (!Number.isFinite(entry.locationLat) || !Number.isFinite(entry.locationLng)) {
    return 'Latitude and longitude are required.';
  }

  if (!entry.locationDate || !entry.locationTime) {
    return 'Date and time are required.';
  }

  if (entry.locationNotes.length === 0) {
    return 'Add at least one note.';
  }

  if (!TEAM_MEMBERS.includes(entry.entryOwner)) {
    return 'Choose one of the team members.';
  }

  return null;
}

function updateOutput() {
  output.textContent = JSON.stringify(buildEntry(), null, 2);
}

function setLocationStatus(message) {
  locationStatus.textContent = message;
}

function requestLocation() {
  if (!navigator.geolocation) {
    setLocationStatus('GPS unavailable in this browser.');
    return;
  }

  setLocationStatus('Checking location...');

  navigator.geolocation.getCurrentPosition(
    (position) => {
      latInput.value = String(position.coords.latitude);
      lngInput.value = String(position.coords.longitude);
      setLocationStatus(`GPS locked to ${position.coords.accuracy.toFixed(0)}m accuracy.`);
      updateOutput();
    },
    (error) => {
      setLocationStatus(`GPS failed: ${error.message}`);
      updateOutput();
    },
    {
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 30000,
    }
  );
}

async function copyEntry() {
  const json = JSON.stringify(buildEntry(), null, 2);

  await navigator.clipboard.writeText(json);
  setLocationStatus('JSON copied.');
}

function downloadEntry() {
  const entry = buildEntry();
  const blob = new Blob([`${JSON.stringify(entry, null, 2)}\n`], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = `diary-entry-${entry.id}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

async function appendEntry() {
  const entry = buildEntry();
  const validationError = validateEntry(entry);

  if (validationError) {
    setLocationStatus(validationError);
    return;
  }

  appendEntryButton.disabled = true;

  try {
    entry.locationImage = await uploadEntryImages(entry);

    setLocationStatus('Appending entry...');

    const response = await fetch('/api/diary-entries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(entry),
    });
    const result = await response.json();

    if (!response.ok) {
      const imageNote = entry.locationImage.length > 0
        ? ` ${entry.locationImage.length} photo(s) were already uploaded (${entry.locationImage.join(', ')}) but are not linked to any entry yet — fix the issue and click Append again to reuse them, or re-select the photos.`
        : '';
      throw new Error(`${result.error || 'Append failed.'}${imageNote}`);
    }

    idInput.value = String(result.nextId);
    imageInput.value = '';
    updateOutput();
    setLocationStatus(
      `Entry ${entry.id} appended to diary_entries.json${entry.locationImage.length > 0 ? ` with ${entry.locationImage.length} photo(s).` : '.'}`
    );
  } finally {
    appendEntryButton.disabled = false;
  }
}

function initialiseForm() {
  const now = new Date();

  idInput.value = String(getNextEntryId());
  ownerSelect.value = DEFAULT_OWNER;
  dateInput.value = getLocalDateValue(now);
  timeInput.value = getLocalTimeValue(now);
  updateOutput();
  requestLocation();
}

form.addEventListener('input', updateOutput);
refreshLocationButton.addEventListener('click', requestLocation);
imageInput.addEventListener('change', () => {
  const files = Array.from(imageInput.files || []);

  if (files.length === 0) {
    setLocationStatus('No photos selected.');
    return;
  }

  const totalMb = (files.reduce((sum, file) => sum + file.size, 0) / (1024 * 1024)).toFixed(1);
  setLocationStatus(`${files.length} photo${files.length > 1 ? 's' : ''} selected (${totalMb}MB total) — uploaded when you click "Append to Diary".`);
});
appendEntryButton.addEventListener('click', () => {
  appendEntry().catch((error) => {
    setLocationStatus(`Append failed: ${error.message}`);
  });
});
copyEntryButton.addEventListener('click', () => {
  copyEntry().catch((error) => {
    setLocationStatus(`Copy failed: ${error.message}`);
  });
});
downloadEntryButton.addEventListener('click', downloadEntry);

initialiseForm();
