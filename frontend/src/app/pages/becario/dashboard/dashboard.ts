import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../environments/environment';

export interface DashboardData {
  becario: {
    nombres: string;
    apellido_paterno: string;
    codigo_becario: string;
  };
  statsMes: {
    presentes: number;
    faltas: number;
    totalServicios: number;
    tasaAsistencia: number;
  };
  proximoServicio: {
    nombre: string;
    hora: string;
    icono: string;
  };
  riesgo: {
    critico: boolean;
    mensaje: string;
    consecutivas: number;
    alternadas: number;
  };
  menuHoy: {
    existe: boolean;
    fecha: string;
    desayuno: Array<{ nombre: string; es_fondo: boolean }>;
    almuerzo: Array<{ nombre: string; es_fondo: boolean }>;
    
  };
  actividadReciente: Array<{
    id: number;
    fecha: string;
    servicio: 'desayuno' | 'almuerzo';
    hora_registro: string;
    estado: 'presente' | 'falta_injustificada' | 'falta_justificada';
  }>;
}

@Component({
  selector: 'app-dashboard-becario',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss'
})
export class Dashboard implements OnInit {
  private http = inject(HttpClient);

  // Estados usando Angular Signals
  public data = signal<DashboardData | null>(null);
  public loading = signal<boolean>(true);
  public error = signal<string | null>(null);

  ngOnInit(): void {
    this.cargarDashboard();
  }

  public cargarDashboard(): void {
    this.loading.set(true);
    this.http.get<DashboardData>(`${environment.apiUrl}/becario/dashboard`).subscribe({
      next: (res) => {
        this.data.set(res);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set('No se pudo cargar la información del panel.');
        this.loading.set(false);
      }
    });
  }
}
