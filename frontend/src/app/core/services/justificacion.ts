import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

// --- INTERFACES PARA TIPADO DE RESPUESTAS ---
export interface ApiResponse<T = any> {
  success: boolean;
  message?: string;
  data?: T;
}

export interface DashboardBecario {
  estadoBeneficio: string;
  tarjetas: {
    total: number;
    pendientes: number;
    aprobadas: number;
    observadas: number;
  };
  faltas: {
    desayuno: { consecutivas: number; alternadas: number };
    almuerzo: { consecutivas: number; alternadas: number };
  };
}

export interface FaltaPendiente {
  id: number;
  fecha: string;
  servicio: string;
  hora_registro: string;
  fecha_limite: string;
  horas_restantes: number;
}

export interface JustificacionHistorial {
  id: number;
  id_registro_asistencia: number;
  fecha_falta: string;
  servicio: string;
  tipo: string;
  motivo: string;
  estado: 'pendiente' | 'aprobada' | 'rechazada' | 'vencida';
  plazo_cumplido: boolean;
  fecha_subida: string;
  fecha_revision?: string;
  id_archivo_fut?: number | null;
  id_archivo_sustento?: number | null;
  nombre_archivo_fut?: string | null;
  nombre_archivo_sustento?: string | null;
  ruta_fut: string | null;
  ruta_sustento?: string;
  observaciones_revision?: string;
}

@Injectable({
  providedIn: 'root'
})
export class JustificacionService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/justificaciones`;

  /**
   * Obtiene las métricas y resumen de faltas del becario para el Dashboard
   */
  getDashboard(): Observable<ApiResponse<DashboardBecario>> {
    return this.http.get<ApiResponse<DashboardBecario>>(`${this.apiUrl}/dashboard`);
  }

  /**
   * Obtiene las faltas injustificadas disponibles para justificar (< 24 hrs)
   */
  getFaltasPendientes(): Observable<ApiResponse<FaltaPendiente[]>> {
    return this.http.get<ApiResponse<FaltaPendiente[]>>(`${this.apiUrl}/faltas-pendientes`);
  }

  /**
   * Obtiene el historial de justificaciones enviadas
   * @param estado Opcional: 'pendiente' | 'aprobada' | 'rechazada' | 'todos'
   */
  getHistorial(estado?: string): Observable<ApiResponse<JustificacionHistorial[]>> {
    let params = new HttpParams();
    if (estado && estado !== 'todos') {
      params = params.set('estado', estado);
    }
    return this.http.get<ApiResponse<JustificacionHistorial[]>>(`${this.apiUrl}/historial`, { params });
  }

  /**
   * Obtiene el detalle de una justificación específica
   */
  getDetalle(id: number): Observable<ApiResponse<JustificacionHistorial>> {
    return this.http.get<ApiResponse<JustificacionHistorial>>(`${this.apiUrl}/detalle/${id}`);
  }

  /**
   * Registra una nueva solicitud enviando multipart/form-data (FUT + Sustento)
   * @param formData Objeto FormData armado en el componente
   */
  registrarJustificacion(formData: FormData): Observable<ApiResponse> {
    // HttpClient configura automáticamente las cabeceras multipart/form-data al pasar FormData
    return this.http.post<ApiResponse>(`${this.apiUrl}/registrar`, formData);
  }

  /**
   * [ADMIN / ASISTENTA SOCIAL] Aprobar justificación
   */
  aprobarJustificacion(id: number, observaciones: string = ''): Observable<ApiResponse> {
    return this.http.put<ApiResponse>(`${this.apiUrl}/aprobar/${id}`, { observaciones });
  }

  /**
   * [ADMIN / ASISTENTA SOCIAL] Rechazar justificación
   */
  rechazarJustificacion(id: number, observaciones: string): Observable<ApiResponse> {
    return this.http.put<ApiResponse>(`${this.apiUrl}/rechazar/${id}`, { observaciones });
  }
}
