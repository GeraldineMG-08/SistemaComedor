import { Component, OnInit, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AsistenciaService, ResumenContadores, RegistroAsistencia, FiltrosAsistencia } from '../../../core/services/asistencia';

export type EstadoAsistencia = 'presente' | 'falta_injustificada' | 'falta_justificada';
export type TipoServicio = 'desayuno' | 'almuerzo' | 'cena';

export interface EstadisticasAsistencia {
  presentes: number;
  faltas: number;
  justificadas: number;
  total: number;
}

export interface RiesgoAcademico {
  consecutivasActuales: number;
  alternadasTotales: number;
  servicioAfectado: string | null;
  estadoCritico: boolean;
  mensajeAlerta: string;
}

@Component({
  selector: 'app-historial-asistencia',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, RouterLink],
  templateUrl: './historial-asistencia.html',
  styleUrl: './historial-asistencia.scss',
})
export class HistorialAsistencia implements OnInit {
  private fb = inject(FormBuilder);
  private asistenciaService = inject(AsistenciaService);

  public isLoading = signal<boolean>(false);
  public errorMensaje = signal<string | null>(null);
  public fechaHoy = signal<string>(new Date().toLocaleDateString('es-PE'));
  
  public registros = signal<RegistroAsistencia[]>([]);
  public contadoresServicio = signal<ResumenContadores[]>([]);

  public filterForm!: FormGroup;

  ngOnInit(): void {
    this.inicializarFormulario();
    this.cargarHistorial();
  }

  private inicializarFormulario(): void {
    const date = new Date();
    const primerDiaMes = new Date(date.getFullYear(), date.getMonth(), 1)
      .toISOString().split('T')[0];
    const ultimoDiaMes = new Date(date.getFullYear(), date.getMonth() + 1, 0)
      .toISOString().split('T')[0];

    this.filterForm = this.fb.group({
      fecha_inicio: [primerDiaMes],
      fecha_fin: [ultimoDiaMes],
      servicio: [''],
      estado: ['']
    });
  }

  public cargarHistorial(): void {
    this.isLoading.set(true);
    this.errorMensaje.set(null);

    const filtros: FiltrosAsistencia = this.filterForm.value;

    this.asistenciaService.obtenerHistorial(filtros).subscribe({
      next: (res) => {
        this.registros.set(res.registros);
        this.contadoresServicio.set(res.contadoresServicio);
        this.isLoading.set(false);
      },
      error: () => {
        this.errorMensaje.set('Error al conectar con la base de datos de asistencias.');
        this.isLoading.set(false);
      }
    });
  }

  public limpiarFiltros(): void {
    this.inicializarFormulario();
    this.cargarHistorial();
  }

  // --- COMPUTED SIGNALS ---

  public stats = computed<EstadisticasAsistencia>(() => {
    const list = this.registros();
    return {
      presentes: list.filter(r => r.estado === 'presente').length,
      faltas: list.filter(r => r.estado === 'falta_injustificada').length,
      justificadas: list.filter(r => r.estado === 'falta_justificada').length,
      total: list.length
    };
  });

  /**
   * Evalúa las faltas por cada servicio según las reglas institucionales:
   * 3 consecutivas o 5 alternadas en el mes
   */
  public riesgo = computed<RiesgoAcademico>(() => {
    const contadores = this.contadoresServicio();
    
    let consecutivasActuales = 0;
    let alternadasTotales = 0;
    let servicioCritico: string | null = null;
    let estadoCritico = false;
    let mensajeAlerta = '';

    for (const c of contadores) {
      if (c.faltas_consecutivas > consecutivasActuales) {
        consecutivasActuales = c.faltas_consecutivas;
      }
      if (c.faltas_alternadas_mes > alternadasTotales) {
        alternadasTotales = c.faltas_alternadas_mes;
      }

      if (c.faltas_consecutivas >= 3 || c.faltas_alternadas_mes >= 5) {
        estadoCritico = true;
        servicioCritico = c.servicio;
        mensajeAlerta = `¡ALERTA MÁXIMA! Acumulas ${c.faltas_consecutivas} faltas consecutivas o ${c.faltas_alternadas_mes} alternadas en el servicio de ${c.servicio.toUpperCase()}. Estás en riesgo de perder el beneficio.`;
        break;
      }
    }

    if (!estadoCritico && consecutivasActuales === 2) {
      mensajeAlerta = 'Advertencia: Tienes 2 faltas consecutivas acumuladas en un servicio. Una más y podrías ser sancionado.';
    }

    return {
      consecutivasActuales,
      alternadasTotales,
      servicioAfectado: servicioCritico,
      estadoCritico,
      mensajeAlerta
    };
  });

  public getIconoServicio(servicio: TipoServicio): string {
    switch (servicio) {
      case 'desayuno': return 'fa-mug-hot';
      case 'almuerzo': return 'fa-utensils';
      case 'cena': return 'fa-moon';
      default: return 'fa-utensils';
    }
  }

  
}
