export const MARKER_DWELL_MS = 2500;
export const PLAYBACK_MODES = {
  dwell: 'dwell',
  stopAtMarkers: 'stop-at-markers',
};

function buildDwellSegments(locations, entryDistancesKm, markerDwellMs) {
  const segments = [];
  let elapsedMs = 0;

  locations.forEach((location, index) => {
    segments.push({
      type: 'stop',
      startElapsedMs: elapsedMs,
      endElapsedMs: elapsedMs + markerDwellMs,
      entryIndex: index,
      distanceKm: entryDistancesKm[index],
      timestampMs: location.timestampMs,
    });
    elapsedMs += markerDwellMs;

    if (index === locations.length - 1) {
      return;
    }

    const nextLocation = locations[index + 1];
    const travelDurationMs = Math.max(nextLocation.timestampMs - location.timestampMs, 1);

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
  });

  return {
    segments,
    totalDurationMs: Math.max(elapsedMs, 1),
  };
}

function buildTravelSegments(locations, entryDistancesKm) {
  const segments = [];
  let elapsedMs = 0;

  for (let index = 0; index < locations.length - 1; index += 1) {
    const currentLocation = locations[index];
    const nextLocation = locations[index + 1];
    const travelDurationMs = Math.max(nextLocation.timestampMs - currentLocation.timestampMs, 1);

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

function findSegment(segments, elapsedMs) {
  return segments.find(
    (segment) => elapsedMs >= segment.startElapsedMs && elapsedMs <= segment.endElapsedMs
  ) || segments[segments.length - 1];
}

function getStopFrame(segment, locations) {
  return {
    distanceKm: segment.distanceKm,
    activeEntryIndex: segment.entryIndex,
    currentTimestampMs: segment.timestampMs,
    currentLocation: locations[segment.entryIndex],
  };
}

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

function getStopAtMarkersFrame(segments, locations, elapsedMs, totalDurationMs) {
  if (elapsedMs <= 0) {
    return {
      distanceKm: segments[0].fromDistanceKm,
      activeEntryIndex: 0,
      currentTimestampMs: locations[0].timestampMs,
      currentLocation: locations[0],
    };
  }

  if (elapsedMs >= totalDurationMs) {
    const lastIndex = locations.length - 1;
    const lastSegment = segments[segments.length - 1];

    return {
      distanceKm: lastSegment.toDistanceKm,
      activeEntryIndex: lastIndex,
      currentTimestampMs: locations[lastIndex].timestampMs,
      currentLocation: locations[lastIndex],
    };
  }

  for (const segment of segments) {
    if (elapsedMs === segment.startElapsedMs) {
      return {
        distanceKm: segment.fromDistanceKm,
        activeEntryIndex: segment.fromIndex,
        currentTimestampMs: segment.startTimestampMs,
        currentLocation: locations[segment.fromIndex],
      };
    }

    if (elapsedMs === segment.endElapsedMs) {
      return {
        distanceKm: segment.toDistanceKm,
        activeEntryIndex: segment.toIndex,
        currentTimestampMs: segment.endTimestampMs,
        currentLocation: locations[segment.toIndex],
      };
    }

    if (elapsedMs > segment.startElapsedMs && elapsedMs < segment.endElapsedMs) {
      return getTravelFrame(segment, locations, elapsedMs);
    }
  }

  const fallbackIndex = locations.length - 1;
  const fallbackSegment = segments[segments.length - 1];

  return {
    distanceKm: fallbackSegment.toDistanceKm,
    activeEntryIndex: fallbackIndex,
    currentTimestampMs: locations[fallbackIndex].timestampMs,
    currentLocation: locations[fallbackIndex],
  };
}

export function createPlayback({
  locations,
  entryDistancesKm,
  markerDwellMs = MARKER_DWELL_MS,
  onFrame,
  onPlayingChange,
  getSpeedMultiplier,
  getPlaybackMode,
}) {
  const playbackMode = getPlaybackMode();
  const effectiveMarkerDwellMs = markerDwellMs * Math.max(getSpeedMultiplier(), 0.1);
  const { segments, totalDurationMs } =
    playbackMode === PLAYBACK_MODES.stopAtMarkers
      ? buildTravelSegments(locations, entryDistancesKm)
      : buildDwellSegments(locations, entryDistancesKm, effectiveMarkerDwellMs);

  let elapsedPlaybackMs = 0;
  let animationFrameId = null;
  let lastFrameTime = 0;
  let isPlaying = false;

  function emitFrame() {
    const clampedElapsedMs = Math.max(0, Math.min(elapsedPlaybackMs, totalDurationMs));
    elapsedPlaybackMs = clampedElapsedMs;

    const frame =
      playbackMode === PLAYBACK_MODES.stopAtMarkers
        ? getStopAtMarkersFrame(segments, locations, clampedElapsedMs, totalDurationMs)
        : (() => {
            const segment = findSegment(segments, clampedElapsedMs);
            return segment.type === 'stop'
              ? getStopFrame(segment, locations)
              : getTravelFrame(segment, locations, clampedElapsedMs);
          })();

    onFrame({
      ...frame,
      elapsedPlaybackMs: clampedElapsedMs,
      totalDurationMs,
    });
  }

  function stop() {
    isPlaying = false;
    lastFrameTime = 0;

    if (animationFrameId) {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }

    onPlayingChange(false);
  }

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
      const activeTravelSegment = segments.find(
        (segment) =>
          previousElapsedMs >= segment.startElapsedMs &&
          previousElapsedMs < segment.endElapsedMs
      );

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
    renderInitialFrame() {
      elapsedPlaybackMs = 0;
      emitFrame();
    },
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
    pause() {
      stop();
    },
    seekByPercent(percent) {
      elapsedPlaybackMs = (Math.max(0, Math.min(percent, 100)) / 100) * totalDurationMs;
      emitFrame();
    },
    getProgressPercent() {
      return (elapsedPlaybackMs / totalDurationMs) * 100;
    },
  };
}
