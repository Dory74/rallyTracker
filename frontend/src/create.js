import rawEntries from './assets/diary_entries.json';

const TEAM_MEMBERS = ['Adam', 'Ari', 'Blake Smith', 'Zac'];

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
    locationImage: splitLines(imageInput.value),
    entryOwner: ownerSelect.value,
  };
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
  setLocationStatus('Appending entry...');

  try {
    const response = await fetch('/api/diary-entries', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(entry),
    });
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'Append failed.');
    }

    idInput.value = String(result.nextId);
    updateOutput();
    setLocationStatus(`Entry ${entry.id} appended to diary_entries.json.`);
  } finally {
    appendEntryButton.disabled = false;
  }
}

function initialiseForm() {
  const now = new Date();

  idInput.value = String(getNextEntryId());
  ownerSelect.value = TEAM_MEMBERS[0];
  dateInput.value = getLocalDateValue(now);
  timeInput.value = getLocalTimeValue(now);
  updateOutput();
  requestLocation();
}

form.addEventListener('input', updateOutput);
refreshLocationButton.addEventListener('click', requestLocation);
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
