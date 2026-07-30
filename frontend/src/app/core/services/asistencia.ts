import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

// --- INTERFACES PARA TIPADO DE RESPUESTAS ---
export interface RegistroAsistencia {
  id: number;
  id_becario: number;
  fecha: string;
  hora_registro: string;
  servicio: 'desayuno' | 'almuerzo' | 'cena';
  estado: 'presente' | 'falta_injustificada' | 'falta_justificada';
}

export interface ResumenContadores {
  servicio: string;
  faltas_consecutivas: number;
  faltas_alternadas_mes: number;
}

export interface HistorialAsistenciaResponse {
  registros: RegistroAsistencia[];
  contadoresServicio: ResumenContadores[];
}

export interface FiltrosAsistencia {
  fecha_inicio?: string;
  fecha_fin?: string;
  servicio?: string;
  estado?: string;
}

@Injectable({
  providedIn: 'root'
})
export class AsistenciaService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/asistencia`;

  /**
   * Obtiene el historial de asistencia del becario autenticado
   * @param filtros Filtros opcionales (fecha_inicio, fecha_fin, servicio, estado)
   */
  obtenerHistorial(filtros?: FiltrosAsistencia): Observable<HistorialAsistenciaResponse> {
    let params = new HttpParams();

    if (filtros) {
      if (filtros.fecha_inicio) params = params.set('fecha_inicio', filtros.fecha_inicio);
      if (filtros.fecha_fin) params = params.set('fecha_fin', filtros.fecha_fin);
      if (filtros.servicio) params = params.set('servicio', filtros.servicio);
      if (filtros.estado) params = params.set('estado', filtros.estado);
    }

    return this.http.get<HistorialAsistenciaResponse>(`${this.apiUrl}/historial`, { params });
  }
}

