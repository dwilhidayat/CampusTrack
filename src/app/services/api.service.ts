import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

@Injectable({
  providedIn: 'root'
})
export class ApiService {

  // API Gateway Base URL
  baseUrl = 'http://localhost:8080';

  // Fallback bus list used if backend is not yet updated to allow DRIVER access
  private readonly FALLBACK_BUSES = [
    { id: 1, busCode: 'BUS-101', plateNumber: 'WAA 1234', routeId: 1 },
    { id: 2, busCode: 'BUS-202', plateNumber: 'JQC 5678', routeId: 2 },
    { id: 3, busCode: 'BUS-303', plateNumber: 'BND 9012', routeId: 3 }
  ];

  constructor(private http: HttpClient) {}

  login(email: string, password: string): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/api/auth/login`, { email, password });
  }

  private getAuthHeaders() {
    const token = localStorage.getItem('token');
    return {
      headers: {
        Authorization: `Bearer ${token}`
      }
    };
  }

  // Get buses — tries real API first, falls back to mock if backend blocks DRIVER
  getBuses(): Observable<any[]> {
    return this.http.get<any>(`${this.baseUrl}/api/buses`, this.getAuthHeaders()).pipe(
      map((res: any) => res?.data || res || []),
      catchError(() => of(this.FALLBACK_BUSES))
    );
  }

  // Get all routes (public)
  getRoutes(): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/api/routes`);
  }

  // Get a single route by ID (public)
  getRoute(routeId: number): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/api/routes/${routeId}`);
  }

  // Get all stops for a route (public)
  getStopsByRoute(routeId: number): Observable<any> {
    return this.http.get<any>(`${this.baseUrl}/api/routes/${routeId}/stops`);
  }

  startTrip(busId: number): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/api/trips/start`, { busId }, this.getAuthHeaders());
  }

  sendLocation(data: { tripId: number, busId: number, latitude: number, longitude: number }): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/api/locations`, data, this.getAuthHeaders());
  }

  completeTrip(tripId: number): Observable<any> {
    return this.http.post<any>(`${this.baseUrl}/api/trips/${tripId}/complete`, {}, this.getAuthHeaders());
  }
}
