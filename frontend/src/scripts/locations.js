import rawLocations from '../assets/diary_entries.json';

export function getLocations() {
  return [...rawLocations]
    .map((location) => {
      const timestamp = new Date(`${location.locationDate}T${location.locationTime}:00`);

      return {
        ...location,
        timestamp,
        timestampMs: timestamp.getTime(),
      };
    })
    .filter((location) => Number.isFinite(location.timestampMs))
    .sort((a, b) => a.timestampMs - b.timestampMs);
}

export function formatPlaybackTime(timestampMs) {
  return new Date(timestampMs).toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
