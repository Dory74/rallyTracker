import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-routing-machine';
import 'leaflet-routing-machine/dist/leaflet-routing-machine.css';
import * as turf from '@turf/turf';

import carIconUrl from '../assets/carIcon.png';

const FOLLOW_TOLERANCE_RATIO = 0.18;
const FOLLOW_STEP_PX = 10;

export function createMapView(locations) {
  const map = L.map('map').setView([locations[0].locationLat, locations[0].locationLng], 8);
  const markers = [];
  let shouldFollowProgress = true;

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  locations.forEach((location) => {
    const marker = L.marker([location.locationLat, location.locationLng]).addTo(map);
    marker.bindPopup(`
      <b>${location.locationAddress}</b><br>
      ${location.locationDate} ${location.locationTime}<br><br>
      ${location.locationNotes.join('<br>')}<br><br>
      <a href="#">${location.entryOwner}</a>
    `);
    markers.push(marker);
  });

  const control = L.Routing.control({
    waypoints: locations.map((location) => L.latLng(location.locationLat, location.locationLng)),
    show: false,
    addWaypoints: false,
    draggableWaypoints: false,
    fitSelectedRoutes: true,
    createMarker: () => null,
  }).addTo(map);

  const progressMarker = L.marker(
    [locations[0].locationLat, locations[0].locationLng],
    {
      icon: L.icon({
        iconUrl: carIconUrl,
        shadowUrl: carIconUrl,
        iconSize: [60, 55],
        shadowSize: [0, 0],
        iconAnchor: [35, 30],
        shadowAnchor: [4, 62],
        popupAnchor: [-3, -76],
      }),
    }
  ).addTo(map);

  let routeLine = null;
  let routeLengthKm = 0;
  let entryDistancesKm = [];
  let routeReadyCallback = () => {};
  let activePopupIndex = null;

  function closeAllPopups() {
    markers.forEach((marker) => marker.closePopup());
    activePopupIndex = null;
  }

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
    markers[entryIndex].openPopup();
    activePopupIndex = entryIndex;
  }

  function moveProgressMarker(distanceKm) {
    if (!routeLine) {
      return;
    }

    const safeDistanceKm = Math.max(0, Math.min(distanceKm, routeLengthKm));
    const point = turf.along(routeLine, safeDistanceKm, { units: 'kilometers' });
    const [lng, lat] = point.geometry.coordinates;
    const markerLatLng = L.latLng(lat, lng);

    progressMarker.setLatLng(markerLatLng);

    if (!shouldFollowProgress) {
      return;
    }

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

    if (offsetX > toleranceX || offsetY > toleranceY) {
      const stepX = offsetX > toleranceX
        ? Math.sign(deltaX) * Math.min(FOLLOW_STEP_PX, offsetX - toleranceX)
        : 0;
      const stepY = offsetY > toleranceY
        ? Math.sign(deltaY) * Math.min(FOLLOW_STEP_PX, offsetY - toleranceY)
        : 0;

      map.panBy([stepX, stepY], {
        animate: true,
        duration: 0.2,
      });
    }
  }

  control.on('routesfound', (event) => {
    const route = event.routes[0];
    const routeCoordinates = route.coordinates.map((coordinate) => [coordinate.lng, coordinate.lat]);

    routeLine = turf.lineString(routeCoordinates);
    routeLengthKm = turf.length(routeLine, { units: 'kilometers' });
    entryDistancesKm = locations.map((location) => {
      const snappedPoint = turf.nearestPointOnLine(
        routeLine,
        turf.point([location.locationLng, location.locationLat]),
        { units: 'kilometers' }
      );

      return snappedPoint.properties.location;
    });

    routeReadyCallback({
      entryDistancesKm,
      routeLengthKm,
    });
  });

  return {
    onRouteReady(callback) {
      routeReadyCallback = callback;
    },
    setFollowProgress(nextValue) {
      shouldFollowProgress = nextValue;
    },
    renderFrame(frame) {
      moveProgressMarker(frame.distanceKm);
      showEntryPopup(frame.activeEntryIndex);
    },
  };
}
