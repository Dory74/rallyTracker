export const MARKER_DWELL_MS = 2500;
export const PLAYBACK_MODES = {
  dwell: 'dwell',
  stopAtMarkers: 'stop-at-markers',
};

/*
 * This file owns playback timing.
 * It turns real entry timestamps into route segments that can be animated.
 * It supports two playback modes: pausing briefly at every marker, or stopping at markers.
 * It reports frame objects to main.js so the map and controls can update.
 */

/**
 * Builds one frame object for a location marker.
 *
 * Parameters:
 * - distanceKm: the route distance for this marker.
 * - entryIndex: the index of the active location.
 * - timestampMs: the time to show in the controls.
 * - locations: the sorted location entries.
 * Returns: a playback frame object.
 */
function createMarkerFrame(distanceKm, entryIndex, timestampMs, locations) {
  return {
    distanceKm,
    activeEntryIndex: entryIndex,
    currentTimestampMs: timestampMs,
    currentLocation: locations[entryIndex],
  };
}

/**
 * Caps a real timestamp gap to the configured playback maximum.
 *
 * Parameters:
 * - realTimeGapMs: the real timestamp difference between two locations.
 * - maxSpotDurationMs: the maximum playback time for one location gap.
 * Returns: a safe playback duration in milliseconds.
 */
function getTravelDurationMs(realTimeGapMs, maxSpotDurationMs) {
  const safeGapMs = Math.max(realTimeGapMs, 1);

  if (Number.isFinite(maxSpotDurationMs) && maxSpotDurationMs > 0) {
    return Math.min(safeGapMs, maxSpotDurationMs);
  }

  return safeGapMs;
}

/**
 * Builds playback segments that include a short pause at each marker.
 *
 * Parameters:
 * - locations: sorted location entries.
 * - entryDistancesKm: route distances for each location.
 * - markerDwellMs: how long to pause at each marker.
 * - maxSpotDurationMs: maximum playback duration for one real timestamp gap.
 * Returns: an object containing segments and totalDurationMs.
 */
function buildDwellSegments(locations, entryDistancesKm, markerDwellMs, maxSpotDurationMs) {
  const segments = [];
  let elapsedMs = 0;

  for (let index = 0; index < locations.length; index += 1) {
    const location = locations[index];

    segments.push({
      type: 'stop',
      startElapsedMs: elapsedMs,
      endElapsedMs: elapsedMs + markerDwellMs,
      entryIndex: index,
      distanceKm: entryDistancesKm[index],
      timestampMs: location.timestampMs,
    });
    elapsedMs += markerDwellMs;

    if (index < locations.length - 1) {
      const nextLocation = locations[index + 1];
      const realTimeGapMs = nextLocation.timestampMs - location.timestampMs;
      const travelDurationMs = getTravelDurationMs(realTimeGapMs, maxSpotDurationMs);

      segments.push({
        type: 'travel',
        startElapsedMs: elapsedMs,
        endElapsedMs: elapsedMs + travelDurationMs,
        fromIndex: index,
        toIndex: index + 1,
        fromDistanceKm: entryDistancesKm[index],
        toDistanceKm: entryDistancesKm[index + 1],
        startTimestampMs: location.timestampMs,
        endTimestampMs: nextLocation.timestampMs,
      });
      elapsedMs += travelDurationMs;
    }
  }

  return {
    segments,
    totalDurationMs: Math.max(elapsedMs, 1),
  };
}

/**
 * Builds playback segments that only cover movement between markers.
 *
 * Parameters:
 * - locations: sorted location entries.
 * - entryDistancesKm: route distances for each location.
 * - maxSpotDurationMs: maximum playback duration for one real timestamp gap.
 * Returns: an object containing segments and totalDurationMs.
 */
function buildTravelSegments(locations, entryDistancesKm, maxSpotDurationMs) {
  const segments = [];
  let elapsedMs = 0;

  for (let index = 0; index < locations.length - 1; index += 1) {
    const currentLocation = locations[index];
    const nextLocation = locations[index + 1];
    const realTimeGapMs = nextLocation.timestampMs - currentLocation.timestampMs;
    const travelDurationMs = getTravelDurationMs(realTimeGapMs, maxSpotDurationMs);

    segments.push({
      type: 'travel',
      startElapsedMs: elapsedMs,
      endElapsedMs: elapsedMs + travelDurationMs,
      fromIndex: index,
      toIndex: index + 1,
      fromDistanceKm: entryDistancesKm[index],
      toDistanceKm: entryDistancesKm[index + 1],
      startTimestampMs: currentLocation.timestampMs,
      endTimestampMs: nextLocation.timestampMs,
    });
    elapsedMs += travelDurationMs;
  }

  return {
    segments,
    totalDurationMs: Math.max(elapsedMs, 1),
  };
}

/**
 * Finds the segment that contains the current playback time.
 *
 * Parameters:
 * - segments: the playback segments.
 * - elapsedMs: the current playback time.
 * Returns: the matching segment, or the final segment as a fallback.
 */
function findSegment(segments, elapsedMs) {
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];

    if (elapsedMs >= segment.startElapsedMs && elapsedMs <= segment.endElapsedMs) {
      return segment;
    }
  }

  return segments[segments.length - 1];
}

/**
 * Creates a frame for a stop segment.
 *
 * Parameters:
 * - segment: a stop segment from buildDwellSegments().
 * - locations: sorted location entries.
 * Returns: a playback frame object.
 */
function getStopFrame(segment, locations) {
  return createMarkerFrame(segment.distanceKm, segment.entryIndex, segment.timestampMs, locations);
}

/**
 * Creates a frame for travel between two entries.
 *
 * Parameters:
 * - segment: a travel segment.
 * - locations: sorted location entries.
 * - elapsedMs: the current playback time.
 * Returns: a playback frame object.
 */
function getTravelFrame(segment, locations, elapsedMs) {
  const segmentElapsedMs = elapsedMs - segment.startElapsedMs;
  const segmentDurationMs = Math.max(segment.endElapsedMs - segment.startElapsedMs, 1);
  const progress = segmentElapsedMs / segmentDurationMs;

  return {
    distanceKm: segment.fromDistanceKm + ((segment.toDistanceKm - segment.fromDistanceKm) * progress),
    activeEntryIndex: null,
    currentTimestampMs:
      segment.startTimestampMs + ((segment.endTimestampMs - segment.startTimestampMs) * progress),
    currentLocation: locations[segment.toIndex],
  };
}

/**
 * Finds the active travel segment for stop-at-markers mode.
 *
 * Parameters:
 * - segments: travel-only playback segments.
 * - elapsedMs: the previous playback time.
 * Returns: the active travel segment, or null if none is active.
 */
function findActiveTravelSegment(segments, elapsedMs) {
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];

    if (elapsedMs >= segment.startElapsedMs && elapsedMs < segment.endElapsedMs) {
      return segment;
    }
  }

  return null;
}

/**
 * Creates the correct frame for stop-at-markers mode.
 *
 * Parameters:
 * - segments: travel-only playback segments.
 * - locations: sorted location entries.
 * - elapsedMs: the current playback time.
 * - totalDurationMs: the full playback duration.
 * Returns: a playback frame object.
 */
function getStopAtMarkersFrame(segments, locations, elapsedMs, totalDurationMs) {
  if (elapsedMs <= 0) {
    return createMarkerFrame(segments[0].fromDistanceKm, 0, locations[0].timestampMs, locations);
  }

  if (elapsedMs >= totalDurationMs) {
    const lastIndex = locations.length - 1;
    const lastSegment = segments[segments.length - 1];

    return createMarkerFrame(
      lastSegment.toDistanceKm,
      lastIndex,
      locations[lastIndex].timestampMs,
      locations
    );
  }

  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];

    if (elapsedMs === segment.startElapsedMs) {
      return createMarkerFrame(
        segment.fromDistanceKm,
        segment.fromIndex,
        segment.startTimestampMs,
        locations
      );
    }

    if (elapsedMs === segment.endElapsedMs) {
      return createMarkerFrame(
        segment.toDistanceKm,
        segment.toIndex,
        segment.endTimestampMs,
        locations
      );
    }

    if (elapsedMs > segment.startElapsedMs && elapsedMs < segment.endElapsedMs) {
      return getTravelFrame(segment, locations, elapsedMs);
    }
  }

  const fallbackIndex = locations.length - 1;
  const fallbackSegment = segments[segments.length - 1];

  return createMarkerFrame(
    fallbackSegment.toDistanceKm,
    fallbackIndex,
    locations[fallbackIndex].timestampMs,
    locations
  );
}

/**
 * Creates the playback controller used by main.js.
 *
 * Parameters:
 * - config: locations, distances, callbacks, speed getter, and mode getter.
 * Returns: an object with methods to render, play/pause, seek, and read progress.
 */
export function createPlayback(config) {
  const locations = config.locations;
  const entryDistancesKm = config.entryDistancesKm;
  const markerDwellMs = config.markerDwellMs || MARKER_DWELL_MS;
  const maxSpotDurationMs = config.maxSpotDurationMs;
  const onFrame = config.onFrame;
  const onPlayingChange = config.onPlayingChange;
  const getSpeedMultiplier = config.getSpeedMultiplier;
  const getPlaybackMode = config.getPlaybackMode;
  const playbackMode = getPlaybackMode();
  const effectiveMarkerDwellMs = markerDwellMs * Math.max(getSpeedMultiplier(), 0.1);
  let segmentData = null;

  if (playbackMode === PLAYBACK_MODES.stopAtMarkers) {
    segmentData = buildTravelSegments(locations, entryDistancesKm, maxSpotDurationMs);
  } else {
    segmentData = buildDwellSegments(
      locations,
      entryDistancesKm,
      effectiveMarkerDwellMs,
      maxSpotDurationMs
    );
  }

  const segments = segmentData.segments;
  const totalDurationMs = segmentData.totalDurationMs;
  let elapsedPlaybackMs = 0;
  let animationFrameId = null;
  let lastFrameTime = 0;
  let isPlaying = false;

  /**
   * Builds the current frame and sends it to the app.
   *
   * Parameters: none.
   * Returns: nothing.
   */
  function emitFrame() {
    const clampedElapsedMs = Math.max(0, Math.min(elapsedPlaybackMs, totalDurationMs));
    let frame = null;

    elapsedPlaybackMs = clampedElapsedMs;

    if (playbackMode === PLAYBACK_MODES.stopAtMarkers) {
      frame = getStopAtMarkersFrame(segments, locations, clampedElapsedMs, totalDurationMs);
    } else {
      const segment = findSegment(segments, clampedElapsedMs);

      if (segment.type === 'stop') {
        frame = getStopFrame(segment, locations);
      } else {
        frame = getTravelFrame(segment, locations, clampedElapsedMs);
      }
    }

    onFrame({
      ...frame,
      elapsedPlaybackMs: clampedElapsedMs,
      totalDurationMs,
    });
  }

  /**
   * Stops playback and cancels the next animation frame.
   *
   * Parameters: none.
   * Returns: nothing.
   */
  function stop() {
    isPlaying = false;
    lastFrameTime = 0;

    if (animationFrameId) {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }

    onPlayingChange(false);
  }

  /**
   * Advances playback on each browser animation frame.
   *
   * Parameters:
   * - frameTime: the browser-provided timestamp for the animation frame.
   * Returns: nothing.
   */
  function tick(frameTime) {
    if (!isPlaying) {
      return;
    }

    if (!lastFrameTime) {
      lastFrameTime = frameTime;
    }

    const speedMultiplier = Math.max(getSpeedMultiplier(), 0.1);
    const deltaMs = frameTime - lastFrameTime;
    const previousElapsedMs = elapsedPlaybackMs;
    const nextElapsedMs = elapsedPlaybackMs + (deltaMs * speedMultiplier);
    lastFrameTime = frameTime;

    if (playbackMode === PLAYBACK_MODES.stopAtMarkers) {
      const activeTravelSegment = findActiveTravelSegment(segments, previousElapsedMs);

      if (activeTravelSegment && nextElapsedMs >= activeTravelSegment.endElapsedMs) {
        elapsedPlaybackMs = activeTravelSegment.endElapsedMs;
        emitFrame();
        stop();
        return;
      }
    }

    elapsedPlaybackMs = nextElapsedMs;

    if (elapsedPlaybackMs >= totalDurationMs) {
      elapsedPlaybackMs = totalDurationMs;
      emitFrame();
      stop();
      return;
    }

    emitFrame();
    animationFrameId = requestAnimationFrame(tick);
  }

  return {
    /**
     * Resets playback to the beginning and renders the first frame.
     *
     * Parameters: none.
     * Returns: nothing.
     */
    renderInitialFrame() {
      elapsedPlaybackMs = 0;
      emitFrame();
    },

    /**
     * Starts playback if paused, or pauses playback if already playing.
     *
     * Parameters: none.
     * Returns: nothing.
     */
    toggle() {
      if (isPlaying) {
        stop();
        return;
      }

      if (elapsedPlaybackMs >= totalDurationMs) {
        elapsedPlaybackMs = 0;
      }

      isPlaying = true;
      onPlayingChange(true);
      lastFrameTime = 0;
      animationFrameId = requestAnimationFrame(tick);
    },

    /**
     * Pauses playback without changing the current progress.
     *
     * Parameters: none.
     * Returns: nothing.
     */
    pause() {
      stop();
    },

    /**
     * Moves playback to a percentage of the total timeline.
     *
     * Parameters:
     * - percent: a number from 0 to 100.
     * Returns: nothing.
     */
    seekByPercent(percent) {
      elapsedPlaybackMs = (Math.max(0, Math.min(percent, 100)) / 100) * totalDurationMs;
      emitFrame();
    },

    /**
     * Gets the current playback progress as a percentage.
     *
     * Parameters: none.
     * Returns: a number from 0 to 100.
     */
    getProgressPercent() {
      return (elapsedPlaybackMs / totalDurationMs) * 100;
    },
  };
}
