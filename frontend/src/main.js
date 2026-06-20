import { formatPlaybackTime, getLocations } from './scripts/locations';
import { createMapView } from './scripts/mapView';
import { createPlayback, MARKER_DWELL_MS, PLAYBACK_MODES } from './scripts/playback';

const locations = getLocations();
const mapView = createMapView(locations);

const playPauseButton = document.getElementById('play-pause');
const slider = document.getElementById('progress-slider');
const followCarToggle = document.getElementById('follow-car-toggle');
const stopAtMarkerToggle = document.getElementById('stop-at-marker-toggle');
const speedInput = document.getElementById('speed-multiplier');
const currentTimeLabel = document.getElementById('current-time');
const currentLocationLabel = document.getElementById('current-location');

let playback = null;
let routeData = null;

function updatePlaybackUi(frame) {
  currentTimeLabel.textContent = formatPlaybackTime(frame.currentTimestampMs);
  currentLocationLabel.textContent = frame.currentLocation.locationAddress;
  slider.value = String((frame.elapsedPlaybackMs / frame.totalDurationMs) * 100);
}

function getPlaybackMode() {
  return stopAtMarkerToggle.checked
    ? PLAYBACK_MODES.stopAtMarkers
    : PLAYBACK_MODES.dwell;
}

function updatePlayingState(isPlaying) {
  playPauseButton.textContent = isPlaying ? 'Pause' : 'Play';
}

function rebuildPlaybackAtCurrentProgress() {
  if (!playback) {
    return;
  }

  const currentPercent = playback.getProgressPercent();
  playback.pause();
  createPlaybackInstance(currentPercent);
}

function createPlaybackInstance(initialPercent = 0) {
  if (!routeData) {
    return;
  }

  playback = createPlayback({
    locations,
    entryDistancesKm: routeData.entryDistancesKm,
    markerDwellMs: MARKER_DWELL_MS,
    getSpeedMultiplier: () => Number(speedInput.value) || 1,
    getPlaybackMode,
    onPlayingChange: updatePlayingState,
    onFrame: (frame) => {
      mapView.setFollowProgress(followCarToggle.checked);
      mapView.renderFrame(frame);
      updatePlaybackUi(frame);
    },
  });

  playPauseButton.disabled = false;
  slider.disabled = false;
  playback.seekByPercent(initialPercent);
}

mapView.onRouteReady((nextRouteData) => {
  routeData = nextRouteData;
  createPlaybackInstance(0);
});

playPauseButton.addEventListener('click', () => {
  if (!playback) {
    return;
  }

  playback.toggle();
});

slider.addEventListener('input', (event) => {
  if (!playback) {
    return;
  }

  playback.seekByPercent(Number(event.target.value));
});

speedInput.addEventListener('change', () => {
  const nextValue = Math.max(Number(speedInput.value) || 1, 0.1);
  speedInput.value = String(nextValue);
  rebuildPlaybackAtCurrentProgress();
});

stopAtMarkerToggle.addEventListener('change', () => {
  rebuildPlaybackAtCurrentProgress();
});

playPauseButton.disabled = true;
slider.disabled = true;
currentTimeLabel.textContent = formatPlaybackTime(locations[0].timestampMs);
currentLocationLabel.textContent = `${locations[0].locationAddress} (pause ${MARKER_DWELL_MS / 1000}s)`;
