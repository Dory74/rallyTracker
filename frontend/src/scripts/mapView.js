import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-routing-machine';
import 'leaflet-routing-machine/dist/leaflet-routing-machine.css';
import * as turf from '@turf/turf';

import carIconUrl from '../assets/carIcon.png';

/*
 * This file owns all Leaflet map work.
 * It creates the map, adds entry markers, requests the route line, and moves the car marker.
 * It also opens and closes entry popups while playback moves along the route.
 * Other files talk to the map through the small object returned by createMapView().
 */

const FOLLOW_TOLERANCE_RATIO = 0.18;
const FOLLOW_STEP_PX = 10;
const MIN_MARKER_SCALE = 0.4;
const MAX_MARKER_SCALE = 1;
const FULL_SIZE_MARKER_ZOOM = 8;
const LOW_SIZE_MARKER_ZOOM = 3;

/**
 * Creates a Leaflet icon for the animated car marker.
 *
 * Parameters: none.
 * Returns: a Leaflet icon using the imported car image.
 */
function createCarIcon() {
  return L.icon({
    iconUrl: carIconUrl,
    shadowUrl: carIconUrl,
    className: 'retro-car-icon',
    iconSize: [60, 55],
    shadowSize: [0, 0],
    iconAnchor: [35, 30],
    shadowAnchor: [4, 62],
    popupAnchor: [-3, -76],
  });
}

/**
 * Creates the custom retro marker icon for a diary entry.
 *
 * Parameters:
 * - locationIndex: the zero-based index of the diary entry.
 * Returns: a Leaflet divIcon with HTML that CSS can style.
 */
function createLocationMarkerIcon(locationIndex) {
  const markerNumber = locationIndex + 1;

  return L.divIcon({
    className: 'retro-location-marker',
    html: `
      <span class="retro-location-marker__pin">
        <span class="retro-location-marker__number">${markerNumber}</span>
      </span>
    `,
    iconSize: [34, 42],
    iconAnchor: [17, 40],
    popupAnchor: [0, -38],
  });
}

/**
 * Builds the HTML shown inside a location marker popup.
 *
 * Parameters:
 * - location: one location entry from the diary JSON.
 * Returns: an HTML string for Leaflet's popup.
 */
function buildPopupHtml(location) {
  return `
    <div class="retro-popup">
      <div class="retro-popup__title">${location.locationAddress}</div>
      <div class="retro-popup__timestamp">${location.locationDate} ${location.locationTime}</div>
      <div class="retro-popup__notes">${location.locationNotes.join('<br>')}</div>
      <a class="retro-popup__owner" href="#">${location.entryOwner}</a>
    </div>
  `;
}

/**
 * Creates every static Leaflet marker for the diary entries.
 *
 * Parameters:
 * - map: the Leaflet map instance.
 * - locations: the sorted location entries.
 * Returns: an array of Leaflet markers.
 */
function createLocationMarkers(map, locations) {
  const locationMarkers = [];

  for (let i = 0; i < locations.length; i += 1) {
    const location = locations[i];
    const locationMarker = L.marker([location.locationLat, location.locationLng], {
      icon: createLocationMarkerIcon(i),
      riseOnHover: true,
    }).addTo(map);

    locationMarker.bindPopup(buildPopupHtml(location), {
      className: 'retro-leaflet-popup',
      closeButton: true,
      maxWidth: 280,
    });
    locationMarkers.push(locationMarker);
  }

  return locationMarkers;
}

/**
 * Converts the locations into Leaflet waypoint objects for the routing plugin.
 *
 * Parameters:
 * - locations: the sorted location entries.
 * Returns: an array of Leaflet LatLng objects.
 */
function buildRouteWaypoints(locations) {
  const waypoints = [];

  for (let i = 0; i < locations.length; i += 1) {
    const location = locations[i];
    waypoints.push(L.latLng(location.locationLat, location.locationLng));
  }

  return waypoints;
}

/**
 * Stops Leaflet Routing Machine from creating duplicate route markers.
 *
 * Parameters: none.
 * Returns: null so the routing plugin skips its default marker.
 */
function skipDefaultRouteMarker() {
  return null;
}

/**
 * Creates the hidden Leaflet Routing Machine control that calculates the route.
 *
 * Parameters:
 * - map: the Leaflet map instance.
 * - locations: the sorted location entries.
 * Returns: the Leaflet Routing Machine control.
 */
function createRouteControl(map, locations) {
  return L.Routing.control({
    waypoints: buildRouteWaypoints(locations),
    show: false,
    addWaypoints: false,
    draggableWaypoints: false,
    fitSelectedRoutes: true,
    lineOptions: {
      styles: [
        {
          color: '#12003d',
          opacity: 1,
          weight: 12,
        },
        {
          color: '#ffea00',
          opacity: 1,
          weight: 7,
        },
        {
          color: '#ff4aa2',
          opacity: 0.95,
          weight: 3,
          dashArray: '10 10',
        },
      ],
    },
    createMarker: skipDefaultRouteMarker,
  }).addTo(map);
}

/**
 * Finds how far along the route each diary entry sits.
 *
 * Parameters:
 * - routeLine: a Turf line string for the route.
 * - locations: the sorted location entries.
 * Returns: an array of distances in kilometers, one per location.
 */
function calculateEntryDistances(routeLine, locations) {
  const entryDistancesKm = [];

  for (let i = 0; i < locations.length; i += 1) {
    const location = locations[i];
    const locationPoint = turf.point([location.locationLng, location.locationLat]);
    const snappedPoint = turf.nearestPointOnLine(routeLine, locationPoint, {
      units: 'kilometers',
    });

    // Turf stores the distance along the route in snappedPoint.properties.location.
    entryDistancesKm.push(snappedPoint.properties.location);
  }

  return entryDistancesKm;
}

/**
 * Creates the map view API used by main.js.
 *
 * Parameters:
 * - locations: sorted location entries with timestamps.
 * Returns: an object with methods for route readiness, follow mode, and frame rendering.
 */
export function createMapView(locations) {
  const map = L.map('map').setView([locations[0].locationLat, locations[0].locationLng], 8);
  const locationMarkers = createLocationMarkers(map, locations);
  const progressMarker = L.marker([locations[0].locationLat, locations[0].locationLng], {
    icon: createCarIcon(),
  }).addTo(map);

  let shouldFollowProgress = true;
  let routeLine = null;
  let routeLengthKm = 0;
  let entryDistancesKm = [];
  let routeReadyCallback = handleMissingRouteCallback;
  let activePopupIndex = null;
  let markersVisible = true;

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    className: 'retro-map-tiles',
    maxZoom: 19,
    attribution: '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  // The route control is created after markers so the user's entry markers stay visible.
  const routeControl = createRouteControl(map, locations);

  /**
   * Applies the current marker visibility state to every rendered marker element.
   *
   * Parameters: none.
   * Returns: nothing.
   */
  function applyMarkerVisibility() {
    for (let i = 0; i < locationMarkers.length; i += 1) {
      const markerElement = locationMarkers[i].getElement();

      if (!markerElement) {
        continue;
      }

      markerElement.classList.toggle('retro-location-marker--hidden', !markersVisible);
    }
  }

  /**
   * Updates the marker scale CSS variable so markers shrink when zoomed out,
   * but never grow larger than their designed size.
   *
   * Parameters: none.
   * Returns: nothing.
   */
  function updateMarkerScale() {
    const zoom = map.getZoom();
    const zoomRange = FULL_SIZE_MARKER_ZOOM - LOW_SIZE_MARKER_ZOOM;
    const zoomProgress = (zoom - LOW_SIZE_MARKER_ZOOM) / Math.max(zoomRange, 1);
    const markerScale = Math.max(
      MIN_MARKER_SCALE,
      Math.min(MAX_MARKER_SCALE, zoomProgress)
    );

    map.getContainer().style.setProperty('--location-marker-scale', String(markerScale));
  }

  /**
   * Does nothing until main.js registers a real route-ready callback.
   *
   * Parameters: none.
   * Returns: nothing.
   */
  function handleMissingRouteCallback() {}

  /**
   * Closes all location popups and clears the active popup index.
   *
   * Parameters: none.
   * Returns: nothing.
   */
  function closeAllPopups() {
    for (let i = 0; i < locationMarkers.length; i += 1) {
      locationMarkers[i].closePopup();
    }

    activePopupIndex = null;
  }

  /**
   * Opens the popup for the current entry, or closes popups during travel.
   *
   * Parameters:
   * - entryIndex: the location index to show, or null during travel.
   * Returns: nothing.
   */
  function showEntryPopup(entryIndex) {
    if (entryIndex === null || entryIndex === undefined) {
      if (activePopupIndex !== null) {
        closeAllPopups();
      }
      return;
    }

    if (activePopupIndex === entryIndex) {
      return;
    }

    closeAllPopups();
    locationMarkers[entryIndex].openPopup();
    activePopupIndex = entryIndex;
  }

  /**
   * Gently pans the map if the car moves too far from the visible center.
   *
   * Parameters:
   * - markerLatLng: the car marker's current Leaflet LatLng.
   * Returns: nothing.
   */
  function panMapTowardProgressMarker(markerLatLng) {
    const mapCenter = map.getCenter();
    const mapSize = map.getSize();
    const markerPoint = map.latLngToContainerPoint(markerLatLng);
    const centerPoint = map.latLngToContainerPoint(mapCenter);
    const toleranceX = mapSize.x * FOLLOW_TOLERANCE_RATIO;
    const toleranceY = mapSize.y * FOLLOW_TOLERANCE_RATIO;
    const deltaX = markerPoint.x - centerPoint.x;
    const deltaY = markerPoint.y - centerPoint.y;
    const offsetX = Math.abs(deltaX);
    const offsetY = Math.abs(deltaY);
    let stepX = 0;
    let stepY = 0;

    if (offsetX <= toleranceX && offsetY <= toleranceY) {
      return;
    }

    if (offsetX > toleranceX) {
      stepX = Math.sign(deltaX) * Math.min(FOLLOW_STEP_PX, offsetX - toleranceX);
    }

    if (offsetY > toleranceY) {
      stepY = Math.sign(deltaY) * Math.min(FOLLOW_STEP_PX, offsetY - toleranceY);
    }

    map.panBy([stepX, stepY], {
      animate: true,
      duration: 0.2,
    });
  }

  /**
   * Moves the car marker to the route position for a distance in kilometers.
   *
   * Parameters:
   * - distanceKm: how far along the route the car should be.
   * Returns: nothing.
   */
  function moveProgressMarker(distanceKm) {
    if (!routeLine) {
      return;
    }

    const safeDistanceKm = Math.max(0, Math.min(distanceKm, routeLengthKm));
    const point = turf.along(routeLine, safeDistanceKm, { units: 'kilometers' });
    const [lng, lat] = point.geometry.coordinates;
    const markerLatLng = L.latLng(lat, lng);

    progressMarker.setLatLng(markerLatLng);

    if (shouldFollowProgress) {
      panMapTowardProgressMarker(markerLatLng);
    }
  }

  /**
   * Saves route geometry after Leaflet Routing Machine finds a route.
   *
   * Parameters:
   * - event: the Leaflet Routing Machine routesfound event.
   * Returns: nothing.
   */
  function handleRoutesFound(event) {
    const route = event.routes[0];
    const routeCoordinates = [];

    for (let i = 0; i < route.coordinates.length; i += 1) {
      const coordinate = route.coordinates[i];
      routeCoordinates.push([coordinate.lng, coordinate.lat]);
    }

    routeLine = turf.lineString(routeCoordinates);
    routeLengthKm = turf.length(routeLine, { units: 'kilometers' });
    entryDistancesKm = calculateEntryDistances(routeLine, locations);

    routeReadyCallback({
      entryDistancesKm,
      routeLengthKm,
    });
  }

  routeControl.on('routesfound', handleRoutesFound);
  map.on('zoomend', updateMarkerScale);
  map.on('layeradd', applyMarkerVisibility);
  updateMarkerScale();
  applyMarkerVisibility();

  return {
    /**
     * Registers the callback that runs once routing data is available.
     *
     * Parameters:
     * - callback: a function that receives route distance data.
     * Returns: nothing.
     */
    onRouteReady(callback) {
      routeReadyCallback = callback;
    },

    /**
     * Turns automatic map following on or off.
     *
     * Parameters:
     * - nextValue: true to follow the car, false to leave the map still.
     * Returns: nothing.
     */
    setFollowProgress(nextValue) {
      shouldFollowProgress = nextValue;
    },

    /**
     * Shows or hides entry marker icons while leaving marker popups functional.
     *
     * Parameters:
     * - nextValue: true to show markers, false to hide them.
     * Returns: nothing.
     */
    setMarkerVisibility(nextValue) {
      markersVisible = nextValue;
      applyMarkerVisibility();
    },

    /**
     * Renders one playback frame on the map.
     *
     * Parameters:
     * - frame: the playback frame containing distance and active entry information.
     * Returns: nothing.
     */
    renderFrame(frame) {
      moveProgressMarker(frame.distanceKm);
      showEntryPopup(frame.activeEntryIndex);
    },
  };
}
