import { Component, OnInit, OnDestroy } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '../services/api.service';
import * as L from 'leaflet';

@Component({
  selector: 'app-driver-dashboard',
  templateUrl: './driver-dashboard.page.html',
  styleUrls: ['./driver-dashboard.page.scss'],
  standalone: false
})
export class DriverDashboardPage implements OnInit, OnDestroy {

  tripActive = false;
  availableBuses: any[] = [];
  selectedBusId: number | null = null;
  currentTripId: number | null = null;

  // Route & Stops
  selectedBusRoute: any = null;
  routeStops: any[] = [];
  stopsLoading = false;

  // Leaflet Map
  map: any = null;
  marker: any = null;
  polyline: any = null;
  routeCoordinates: L.LatLngExpression[] = [];

  // GPS
  gpsInterval: any = null;
  currentLat: number | null = null;
  currentLng: number | null = null;

  // Driver Info
  driverEmail = '';
  loading = false;

  // User-visible error/status message
  statusMessage = '';
  statusType: 'error' | 'success' | '' = '';

  constructor(
    private api: ApiService,
    private router: Router
  ) {}

  ngOnInit() {
    this.driverEmail = localStorage.getItem('userEmail') || '';

    // Load available buses — service handles fallback automatically
    this.api.getBuses().subscribe({
      next: (buses: any[]) => {
        this.availableBuses = buses;
        this.checkActiveSession();
      },
      error: () => {
        // Should not reach here since service already handles errors with fallback
        this.checkActiveSession();
      }
    });

    // Initialize map and GPS after a short delay for DOM readiness
    setTimeout(() => {
      this.initMap();
      this.startGPS();
    }, 200);
  }

  ngOnDestroy() {
    this.stopGPSInterval();
    this.destroyMap();
  }

  // ── Session Restore ────────────────────────────────────

  checkActiveSession() {
    const savedTripId = localStorage.getItem('activeTripId');
    const savedBusId = localStorage.getItem('activeBusId');

    if (savedTripId && savedBusId) {
      this.currentTripId = parseInt(savedTripId, 10);
      this.selectedBusId = parseInt(savedBusId, 10);
      this.tripActive = true;
      this.loadRouteForBus(this.selectedBusId);
    }
  }

  // ── Bus & Route Loading ────────────────────────────────

  onBusSelected() {
    // HTML select gives string values — coerce to number
    if (this.selectedBusId !== null) {
      this.selectedBusId = +this.selectedBusId;
    }
    if (!this.selectedBusId) return;
    this.loadRouteForBus(this.selectedBusId);
  }

  loadRouteForBus(busId: number) {
    const numericId = +busId;
    const bus = this.availableBuses.find(b => +b.id === numericId);

    if (!bus || !bus.routeId) {
      // Bus has no route assigned — clear quietly
      this.selectedBusRoute = null;
      this.routeStops = [];
      return;
    }

    const routeId = bus.routeId;
    this.stopsLoading = true;
    this.selectedBusRoute = null;
    this.routeStops = [];

    this.api.getRoute(routeId).subscribe({
      next: (res: any) => {
        this.selectedBusRoute = res?.data || res;
        this.api.getStopsByRoute(routeId).subscribe({
          next: (stopsRes: any) => {
            const raw = stopsRes?.data || stopsRes;
            this.routeStops = Array.isArray(raw) ? raw : [];
            this.stopsLoading = false;
          },
          error: () => {
            this.routeStops = [];
            this.stopsLoading = false;
          }
        });
      },
      error: () => {
        // Route not found — silently ignore (admin hasn't created routes yet)
        this.selectedBusRoute = null;
        this.routeStops = [];
        this.stopsLoading = false;
      }
    });
  }

  // ── Trip Control ───────────────────────────────────────

  startTrip() {
    if (!this.selectedBusId) return;

    this.loading = true;
    this.clearStatus();

    this.api.startTrip(+this.selectedBusId).subscribe({
      next: (res: any) => {
        this.loading = false;
        this.tripActive = true;

        const data = res?.data || res;
        this.currentTripId = data?.id ?? data?.tripId ?? null;

        if (this.currentTripId && this.selectedBusId) {
          localStorage.setItem('activeTripId', this.currentTripId.toString());
          localStorage.setItem('activeBusId', this.selectedBusId.toString());
        }

        if (this.map && !this.polyline) {
          this.polyline = L.polyline([], { color: '#1E3A8A', weight: 5, opacity: 0.85 }).addTo(this.map);
          this.routeCoordinates = [];
        }
      },
      error: (err: any) => {
        this.loading = false;
        const msg = err.error?.message || err.message || 'Could not start trip. Please try again.';
        this.showStatus(msg, 'error');
      }
    });
  }

  completeTrip() {
    if (!this.currentTripId) return;

    this.loading = true;
    this.clearStatus();

    this.api.completeTrip(this.currentTripId).subscribe({
      next: () => {
        this.loading = false;
        this.clearLocalSession();
      },
      error: (err: any) => {
        this.loading = false;
        // Force-clear local state if trip is gone or auth expired
        if ([400, 401, 403, 404].includes(err.status)) {
          this.clearLocalSession();
        } else {
          this.showStatus('Could not end trip. Please try again.', 'error');
        }
      }
    });
  }

  clearLocalSession() {
    this.tripActive = false;
    this.currentTripId = null;
    this.selectedBusId = null;
    this.selectedBusRoute = null;
    this.routeStops = [];
    localStorage.removeItem('activeTripId');
    localStorage.removeItem('activeBusId');
    if (this.polyline) {
      this.polyline.remove();
      this.polyline = null;
    }
    this.routeCoordinates = [];
  }

  // ── GPS Tracking ───────────────────────────────────────

  startGPS() {
    this.stopGPSInterval();
    this.queryCurrentLocation();
    this.gpsInterval = setInterval(() => this.queryCurrentLocation(), 5000);
  }

  queryCurrentLocation() {
    if (!navigator.geolocation) return;

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        this.currentLat = lat;
        this.currentLng = lng;
        this.updateMapLocation(lat, lng);

        if (this.tripActive && this.currentTripId && this.selectedBusId) {
          this.api.sendLocation({
            tripId: this.currentTripId,
            busId: +this.selectedBusId,
            latitude: lat,
            longitude: lng
          }).subscribe({ error: (e: any) => console.error('Location send error', e) });
        }
      },
      (err) => console.warn('GPS unavailable:', err.message),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  stopGPSInterval() {
    if (this.gpsInterval) {
      clearInterval(this.gpsInterval);
      this.gpsInterval = null;
    }
  }

  // ── Map ───────────────────────────────────────────────

  initMap() {
    const center: L.LatLngExpression = [6.0337, 100.3685]; // UUM campus coordinates
    this.destroyMap();

    try {
      this.map = L.map('map', { center, zoom: 16, zoomControl: true });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(this.map);

      const busIcon = L.divIcon({
        className: '',
        html: `<div style="background:#1E3A8A;width:16px;height:16px;border:3px solid #38BDF8;border-radius:50%;box-shadow:0 0 10px rgba(56,189,248,0.8);"></div>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8]
      });

      this.marker = L.marker(center, { icon: busIcon }).addTo(this.map);

      setTimeout(() => { if (this.map) this.map.invalidateSize(); }, 300);
    } catch (e) {
      console.error('Map init error:', e);
    }
  }

  updateMapLocation(lat: number, lng: number) {
    if (this.map && this.marker) {
      const pos: L.LatLngExpression = [lat, lng];
      this.marker.setLatLng(pos);
      this.map.setView(pos, this.map.getZoom());

      if (this.tripActive) {
        if (!this.polyline) {
          this.polyline = L.polyline([], { color: '#1E3A8A', weight: 5, opacity: 0.85 }).addTo(this.map);
        }
        this.routeCoordinates.push(pos);
        this.polyline.setLatLngs(this.routeCoordinates);
      }
    }
  }

  centerMap() {
    if (this.map && this.currentLat && this.currentLng) {
      this.map.setView([this.currentLat, this.currentLng], 17);
    }
  }

  destroyMap() {
    if (this.map) {
      this.map.remove();
      this.map = null;
      this.marker = null;
      this.polyline = null;
      this.routeCoordinates = [];
    }
  }

  getActiveBusCode(): string {
    if (!this.selectedBusId) return '—';
    const bus = this.availableBuses.find(b => +b.id === +this.selectedBusId!);
    return bus ? `${bus.busCode}` : `Bus #${this.selectedBusId}`;
  }

  // ── Status Messages ────────────────────────────────────

  showStatus(msg: string, type: 'error' | 'success') {
    this.statusMessage = msg;
    this.statusType = type;
    setTimeout(() => this.clearStatus(), 4000);
  }

  clearStatus() {
    this.statusMessage = '';
    this.statusType = '';
  }

  // ── Logout ────────────────────────────────────────────

  logout() {
    this.loading = true;
    if (this.tripActive && this.currentTripId) {
      this.api.completeTrip(this.currentTripId).subscribe({
        next: () => this.proceedWithLogout(),
        error: () => this.proceedWithLogout()
      });
    } else {
      this.proceedWithLogout();
    }
  }

  private proceedWithLogout() {
    localStorage.removeItem('token');
    localStorage.removeItem('userEmail');
    localStorage.removeItem('userRole');
    this.clearLocalSession();
    this.stopGPSInterval();
    this.destroyMap();
    this.router.navigate(['/login']);
  }
}
