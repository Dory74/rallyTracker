import { formatPlaybackTime, getLocations } from './scripts/locations';
import { createMapView } from './scripts/mapView';
import { createPlayback, PLAYBACK_MODES } from './scripts/playback';

/*
 * This file wires the app together.
 * It loads prepared location data, creates the map, and creates playback once the route is ready.
 * It also listens to the controls bar so play, seek, speed, follow, and marker-stop settings work.
 * Most map logic lives in mapView.js, and most timing logic lives in playback.js.
 */

const locations = getLocations();
const mapView = createMapView(locations);

const playPauseButton = document.getElementById('play-pause');
const slider = document.getElementById('progress-slider');
const followCarToggle = document.getElementById('follow-car-toggle');
const showMarkersToggle = document.getElementById('show-markers-toggle');
const stopAtMarkerToggle = document.getElementById('stop-at-marker-toggle');
const speedInput = document.getElementById('speed-multiplier');
const currentTimeLabel = document.getElementById('current-time');
const currentLocationLabel = document.getElementById('current-location');

let playback = null;
let routeData = null;

/**
 * Reads the optional maximum playback duration for one recorded spot.
 *
 * Parameters: none.
 * Returns: a millisecond duration, or null when uncapped.
 */
function getMaxSpotDurationMs() {
  const maxSpotDurationHours = Number(import.meta.env.VITE_MAX_SPOT_DURATION_HOURS);

  if (Number.isFinite(maxSpotDurationHours) && maxSpotDurationHours > 0) {
    return maxSpotDurationHours * 60 * 60 * 1000;
  }

  return null;
}

/**
 * Reads the speed input and returns a safe playback speed.
 *
 * Parameters: none.
 * Returns: a number that is at least 0.1.
 */
function getSpeedMultiplier() {
  const speedMultiplier = Number(speedInput.value);

  if (Number.isFinite(speedMultiplier) && speedMultiplier >= 0.1) {
    return speedMultiplier;
  }

  return 1;
}

/**
 * Updates the visible playback controls for one animation frame.
 *
 * Parameters:
 * - frame: the playback frame from playback.js.
 * Returns: nothing.
 */
function updatePlaybackUi(frame) {
  currentTimeLabel.textContent = formatPlaybackTime(frame.currentTimestampMs);
  currentLocationLabel.textContent = frame.currentLocation.locationAddress;
  slider.value = String((frame.elapsedPlaybackMs / frame.totalDurationMs) * 100);
}

/**
 * Reads the stop-at-marker toggle and chooses the playback mode.
 *
 * Parameters: none.
 * Returns: one of the PLAYBACK_MODES values.
 */
function getPlaybackMode() {
  if (stopAtMarkerToggle.checked) {
    return PLAYBACK_MODES.stopAtMarkers;
  }

  return PLAYBACK_MODES.continuous;
}

/**
 * Updates the play button text when playback starts or stops.
 *
 * Parameters:
 * - isPlaying: true when playback is running.
 * Returns: nothing.
 */
function updatePlayingState(isPlaying) {
  if (isPlaying) {
    playPauseButton.textContent = 'Pause';
  } else {
    playPauseButton.textContent = 'Play';
  }
}

/**
 * Rebuilds playback while keeping the current progress percentage.
 *
 * Parameters: none.
 * Returns: nothing.
 */
function rebuildPlaybackAtCurrentProgress() {
  if (!playback) {
    return;
  }

  const currentPercent = playback.getProgressPercent();
  playback.pause();
  createPlaybackInstance(currentPercent);
}

/**
 * Renders one frame onto the map and controls.
 *
 * Parameters:
 * - frame: the playback frame from playback.js.
 * Returns: nothing.
 */
function handlePlaybackFrame(frame) {
  mapView.setFollowProgress(followCarToggle.checked);
  mapView.setMarkerVisibility(showMarkersToggle.checked);
  mapView.renderFrame(frame);
  updatePlaybackUi(frame);
}

/**
 * Creates a new playback controller after route data is available.
 *
 * Parameters:
 * - initialPercent: the progress percentage where playback should start.
 * Returns: nothing.
 */
function createPlaybackInstance(initialPercent = 0) {
  if (!routeData) {
    return;
  }

  playback = createPlayback({
    locations,
    entryDistancesKm: routeData.entryDistancesKm,
    maxSpotDurationMs: getMaxSpotDurationMs(),
    getSpeedMultiplier,
    getPlaybackMode,
    onPlayingChange: updatePlayingState,
    onFrame: handlePlaybackFrame,
  });

  playPauseButton.disabled = false;
  slider.disabled = false;
  playback.seekByPercent(initialPercent);
}

/**
 * Stores route data from the map and creates the first playback controller.
 *
 * Parameters:
 * - nextRouteData: distances calculated by mapView.js.
 * Returns: nothing.
 */
function handleRouteReady(nextRouteData) {
  routeData = nextRouteData;
  createPlaybackInstance(0);
}

/**
 * Handles the play/pause button click.
 *
 * Parameters: none.
 * Returns: nothing.
 */
function handlePlayPauseClick() {
  if (!playback) {
    return;
  }

  playback.toggle();
}

/**
 * Handles slider movement by seeking playback to the selected percentage.
 *
 * Parameters:
 * - event: the input event from the range slider.
 * Returns: nothing.
 */
function handleSliderInput(event) {
  if (!playback) {
    return;
  }

  playback.seekByPercent(Number(event.target.value));
}

/**
 * Handles speed changes and rebuilds playback so dwell timing is recalculated.
 *
 * Parameters: none.
 * Returns: nothing.
 */
function handleSpeedChange() {
  const nextValue = Math.max(getSpeedMultiplier(), 0.1);

  speedInput.value = String(nextValue);
  rebuildPlaybackAtCurrentProgress();
}

/**
 * Handles stop-at-marker mode changes.
 *
 * Parameters: none.
 * Returns: nothing.
 */
function handleStopAtMarkerChange() {
  rebuildPlaybackAtCurrentProgress();
}

/**
 * Handles marker visibility toggle changes.
 *
 * Parameters: none.
 * Returns: nothing.
 */
function handleShowMarkersChange() {
  mapView.setMarkerVisibility(showMarkersToggle.checked);
}

mapView.onRouteReady(handleRouteReady);
playPauseButton.addEventListener('click', handlePlayPauseClick);
slider.addEventListener('input', handleSliderInput);
speedInput.addEventListener('change', handleSpeedChange);
showMarkersToggle.addEventListener('change', handleShowMarkersChange);
stopAtMarkerToggle.addEventListener('change', handleStopAtMarkerChange);

playPauseButton.disabled = true;
slider.disabled = true;
currentTimeLabel.textContent = formatPlaybackTime(locations[0].timestampMs);
currentLocationLabel.textContent = locations[0].locationAddress;
