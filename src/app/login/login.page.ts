import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '../services/api.service';

@Component({
  selector: 'app-login',
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
  standalone: false
})
export class LoginPage {

  email = '';
  password = '';
  loading = false;
  errorMessage = '';
  hasError = false;

  constructor(
    private api: ApiService, 
    private router: Router
  ) {}

  onLoginSubmit() {
    if (!this.email || !this.password) return;

    this.loading = true;
    this.errorMessage = '';
    this.hasError = false;

    this.api.login(this.email, this.password).subscribe({
      next: (res) => {
        this.loading = false;
        
        if (res && res.data && res.data.accessToken) {
          const previousEmail = localStorage.getItem('userEmail');
          const newEmail = res.data.email || this.email;
          
          localStorage.setItem('token', res.data.accessToken);
          localStorage.setItem('userEmail', newEmail);
          localStorage.setItem('userRole', res.data.role || 'DRIVER');
          
          // Only clear active trip cache if logging in as a different user
          if (previousEmail && previousEmail !== newEmail) {
            localStorage.removeItem('activeTripId');
            localStorage.removeItem('activeBusId');
          }
          this.router.navigate(['/dashboard']);
        } else {
          this.triggerError('Authentication failed: Missing session token.');
        }
      },
      error: (err) => {
        this.loading = false;
        console.error('Login error details:', err);
        const detail = err.error?.message || err.message || 'Unable to establish server connection.';
        this.triggerError(`Access Denied: ${detail}`);
      }
    });
  }

  private triggerError(message: string) {
    this.errorMessage = message;
    this.hasError = true;
    
    // Reset shake animation class after completion to allow re-trigger
    setTimeout(() => {
      this.hasError = false;
    }, 450);
  }
}
