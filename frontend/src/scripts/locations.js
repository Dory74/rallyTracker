import rawLocations from '../assets/diary_entries.json';

/*
 * This file prepares location data for the rest of the app.
 * It reads the raw JSON entries imported by Vite.
 * It adds JavaScript Date values so playback can compare times.
 * It also formats timestamps for display in the controls bar.
 */

/**
 * Compares two location entries by their timestamp.
 *
 * Parameters:
 * - firstLocation: the first location to compare.
 * - secondLocation: the second location to compare.
 * Returns: a negative, zero, or positive number for Array.sort().
 */
function sortByTimestamp(firstLocation, secondLocation) {
  return firstLocation.timestampMs - secondLocation.timestampMs;
}

/**
 * Builds a clean, sorted list of location entries from the JSON file.
 *
 * Parameters: none.
 * Returns: an array of location objects with timestamp and timestampMs added.
 */
export function getLocations() {
  const locationsWithTimestamps = [];

  for (let i = 0; i < rawLocations.length; i += 1) {
    const rawLocation = rawLocations[i];
    const timestamp = new Date(`${rawLocation.locationDate}T${rawLocation.locationTime}:00`);
    const timestampMs = timestamp.getTime();

    // Skip entries with dates that JavaScript cannot parse.
    if (Number.isFinite(timestampMs)) {
      locationsWithTimestamps.push({
        ...rawLocation,
        timestamp,
        timestampMs,
      });
    }
  }

  locationsWithTimestamps.sort(sortByTimestamp);

  return locationsWithTimestamps;
}

/**
 * Converts a millisecond timestamp into a readable date and time.
 *
 * Parameters:
 * - timestampMs: the timestamp in milliseconds.
 * Returns: a formatted string such as "20 Jun 2026, 14:30".
 */
export function formatPlaybackTime(timestampMs) {
  return new Date(timestampMs).toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
