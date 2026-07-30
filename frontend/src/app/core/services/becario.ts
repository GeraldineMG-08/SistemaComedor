import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

// ==========================================
// INTERFACES Y MODELOS
// ==========================================

export interface Plato {
  id_componente: number;
  tipo: string;
  plato: string;
  kcal: number;
}

export interface ServicioGrupo {
  id_servicio: number;
  kcal: number;
  items: Plato[];
}

export interface ServiciosActivos {
  desayuno: boolean;
  almuerzo: boolean;
  cena: boolean;
}

export interface MenuDetallado {
  id: number;
  fecha: string;
  estado: string;
  serviciosActivos: ServiciosActivos;
  nutricion: {
    total_kcal: number;
    cantidadPlatos: number;
    serviciosDisponibles: number;
  };
  desayuno: ServicioGrupo;
  almuerzo: ServicioGrupo;
  cena: ServicioGrupo;
}

export interface ResumenMesItem {
  id: number;
  fecha: string;
  estado: string;
  total_kcal: number;
  servicios: number;
}

export interface NavegacionMenu {
  actual: string;
  anterior: string | null;
  siguiente: string | null;
}

export interface ComponenteEstructura {
  id: number;
  componente: string;
  obligatorio: boolean;
}

export interface EstructuraServicios {
  desayuno: ComponenteEstructura[];
  almuerzo: ComponenteEstructura[];
  cena: ComponenteEstructura[];
}

// Wrapper genérico para las respuestas de la API
export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

// ==========================================
// SERVICIO DE ANGULAR
// ==========================================

@Injectable({
  providedIn: 'root'
})
export class BecarioService {
  private http = inject(HttpClient);
  
  // Cambia esta URL según tu backend
  private apiUrl = 'http://localhost:3000/api/becario';

  /**
   * Obtiene el menú publicado para el día actual
   */
  getMenuHoy(): Observable<ApiResponse<MenuDetallado>> {
    return this.http.get<ApiResponse<MenuDetallado>>(`${this.apiUrl}/menu/hoy`);
  }

  /**
   * Obtiene el menú de una fecha específica (YYYY-MM-DD)
   */
  getMenuPorFecha(fecha: string): Observable<ApiResponse<MenuDetallado>> {
    return this.http.get<ApiResponse<MenuDetallado>>(`${this.apiUrl}/menu/fecha/${fecha}`);
  }

  /**
   * Verifica si existe menú publicado en la fecha indicada
   */
  checkExisteMenu(fecha: string): Observable<{ success: boolean; fecha: string; existe: boolean }> {
    return this.http.get<{ success: boolean; fecha: string; existe: boolean }>(`${this.apiUrl}/menu/existe/${fecha}`);
  }

  /**
   * Obtiene el menú de los siguientes 7 días a partir de fechaInicio (YYYY-MM-DD)
   */
  getMenuSemanal(fechaInicio: string): Observable<ApiResponse<MenuDetallado[]>> {
    return this.http.get<ApiResponse<MenuDetallado[]>>(`${this.apiUrl}/menu/semanal`, {
      params: { fechaInicio }
    });
  }

  /**
   * Obtiene el resumen ligero de menús del mes
   */
  getMenusMes(year: number, mes: number): Observable<ApiResponse<ResumenMesItem[]>> {
    return this.http.get<ApiResponse<ResumenMesItem[]>>(`${this.apiUrl}/menu/mes`, {
      params: { year, mes }
    });
  }

  /**
   * Obtiene el mapeo clave-valor optimizado para calendarios UI
   */
  getCalendarioMes(year: number, mes: number): Observable<ApiResponse<Record<string, { estado: string; servicios: number }>>> {
    return this.http.get<ApiResponse<Record<string, { estado: string; servicios: number }>>>(`${this.apiUrl}/menu/calendario`, {
      params: { year, mes }
    });
  }

  /**
   * Obtiene lista de cadenas YYYY-MM-DD con menú publicado
   */
  getFechasConMenu(): Observable<ApiResponse<string[]>> {
    return this.http.get<ApiResponse<string[]>>(`${this.apiUrl}/menu/fechas-publicadas`);
  }

  /**
   * Obtiene los enlaces de fecha anterior y siguiente
   */
  getNavegacionMenu(fecha: string): Observable<ApiResponse<NavegacionMenu>> {
    return this.http.get<ApiResponse<NavegacionMenu>>(`${this.apiUrl}/menu/navegacion/${fecha}`);
  }

  /**
   * Obtiene la plantilla base de componentes
   */
  getEstructuraServicios(): Observable<ApiResponse<EstructuraServicios>> {
    return this.http.get<ApiResponse<EstructuraServicios>>(`${this.apiUrl}/estructura-servicios`);
  }
}