import { Component, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { BecarioService, MenuDetallado, NavegacionMenu } from '../../../core/services/becario';

export type TipoVista = 'dia' | 'semana' | 'mes';

export interface DiaCalendario {
  fechaIso: string;
  numeroDia: number;
  esMesActual: boolean;
  esHoy: boolean;
  tieneMenu: boolean;
  servicios: number;
}

@Component({
  selector: 'app-ver-menu',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './ver-menu.html',
  styleUrls: ['./ver-menu.scss']
})
export class VerMenu implements OnInit {
  private becarioService = inject(BecarioService);

  // =========================================================
  // FEATURE TOGGLE (Interruptor de funciones)
  // Cambia a 'true' si en algún momento vuelve el servicio de cena
  // =========================================================
  mostrarCena = signal<boolean>(false);

  // Estados reactivos con Signals
  vistaActual = signal<TipoVista>('dia');
  fechaActual = signal<Date>(new Date());
  menu = signal<MenuDetallado | null>(null);
  menuSemana = signal<any[]>([]);
  calendarioMes = signal<Record<string, any>>({});
  navegacion = signal<NavegacionMenu | null>(null);
  cargando = signal<boolean>(true);
  errorMsg = signal<string | null>(null);

  ngOnInit(): void {
    this.cargarDatosSegunVista();
  }

  /**
   * Determina qué servicio llamar según la vista activa
   */
  cargarDatosSegunVista(): void {
    const vista = this.vistaActual();
    const fecha = this.fechaActual();

    if (vista === 'dia') {
      this.cargarMenu(fecha);
    } else if (vista === 'semana') {
      this.cargarMenuSemanal(fecha);
    } else if (vista === 'mes') {
      this.cargarMenuMes(fecha);
    }
  }

  /**
   * Carga el menú diario y la navegación
   */
  cargarMenu(fecha: Date): void {
    this.cargando.set(true);
    this.errorMsg.set(null);
    const fechaStr = this.formatearFechaISO(fecha);

    this.becarioService.getMenuPorFecha(fechaStr).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.menu.set(res.data);
          this.obtenerNavegacion(fechaStr);
        } else {
          this.menu.set(null);
        }
        this.cargando.set(false);
      },
      error: (err) => {
        if (err.status === 404) {
          this.menu.set(null);
        } else {
          this.errorMsg.set('No se pudo conectar con el servidor. Intente nuevamente.');
        }
        this.cargando.set(false);
      }
    });
  }

  /**
   * Obtiene las fechas previa y posterior para la navegación diaria
   */
  private obtenerNavegacion(fechaStr: string): void {
    this.becarioService.getNavegacionMenu(fechaStr).subscribe({
      next: (res) => {
        if (res.success) {
          this.navegacion.set(res.data);
        }
      }
    });
  }

  /**
   * Carga el menú semanal
   */
  private cargarMenuSemanal(fecha: Date): void {
    this.cargando.set(true);
    this.errorMsg.set(null);
    const lunes = this.obtenerLunes(fecha);
    const fechaInicioStr = this.formatearFechaISO(lunes);

    this.becarioService.getMenuSemanal(fechaInicioStr).subscribe({
      next: (res) => {
        this.menuSemana.set(res.success ? res.data : []);
        this.cargando.set(false);
      },
      error: () => {
        this.menuSemana.set([]);
        this.errorMsg.set('No se pudo cargar el menú semanal.');
        this.cargando.set(false);
      }
    });
  }

  /**
   * Carga la disponibilidad del mes para el calendario
   */
  private cargarMenuMes(fecha: Date): void {
    this.cargando.set(true);
    this.errorMsg.set(null);
    const year = fecha.getFullYear();
    const mes = fecha.getMonth() + 1;

    this.becarioService.getCalendarioMes(year, mes).subscribe({
      next: (res) => {
        this.calendarioMes.set(res.success ? res.data : {});
        this.cargando.set(false);
      },
      error: () => {
        this.calendarioMes.set({});
        this.errorMsg.set('No se pudo cargar la información del mes.');
        this.cargando.set(false);
      }
    });
  }

  /**
   * Cambia el modo de vista (Día, Semana, Mes)
   */
  cambiarVista(nuevaVista: TipoVista): void {
    this.vistaActual.set(nuevaVista);
    this.cargarDatosSegunVista();
  }

  /**
   * Navegación por fechas dependiendo de la vista activa (+1/-1 día, semana o mes)
   */
  navegar(delta: number): void {
    const fecha = new Date(this.fechaActual());
    const vista = this.vistaActual();

    if (vista === 'dia') {
      fecha.setDate(fecha.getDate() + delta);
    } else if (vista === 'semana') {
      fecha.setDate(fecha.getDate() + (delta * 7));
    } else if (vista === 'mes') {
      fecha.setMonth(fecha.getMonth() + delta);
    }

    this.fechaActual.set(fecha);
    this.cargarDatosSegunVista();
  }

  /**
   * Resetea la fecha al día de hoy
   */
  irHoy(): void {
    this.fechaActual.set(new Date());
    this.cargarDatosSegunVista();
  }

  /**
   * Manejador para la selección con DatePicker
   */
  onFechaSeleccionada(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.value) {
      const partes = input.value.split('-');
      const nuevaFecha = new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));
      this.fechaActual.set(nuevaFecha);
      this.cargarDatosSegunVista();
    }
  }

  /**
   * Al hacer clic en un día desde la Vista Semanal o Calendario
   */
  seleccionarDiaEspecifico(fechaStr: string): void {
    const partes = fechaStr.split('-');
    const nuevaFecha = new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));
    this.fechaActual.set(nuevaFecha);
    this.cambiarVista('dia');
  }

  // --- MATRIZ COMPUTADA PARA EL CALENDARIO ---
  matrizCalendario = computed<DiaCalendario[]>(() => {
    const fecha = this.fechaActual();
    const year = fecha.getFullYear();
    const month = fecha.getMonth();
    const hoyIso = this.formatearFechaISO(new Date());
    const datosMes = this.calendarioMes();

    const primerDiaMes = new Date(year, month, 1);
    const ultimoDiaMes = new Date(year, month + 1, 0);

    let diaSemanaInicio = primerDiaMes.getDay() - 1;
    if (diaSemanaInicio === -1) diaSemanaInicio = 6;

    const dias: DiaCalendario[] = [];

    // Días de relleno del mes anterior
    for (let i = diaSemanaInicio; i > 0; i--) {
      const prevDate = new Date(year, month, 1 - i);
      dias.push({
        fechaIso: this.formatearFechaISO(prevDate),
        numeroDia: prevDate.getDate(),
        esMesActual: false,
        esHoy: false,
        tieneMenu: false,
        servicios: 0
      });
    }

    // Días del mes actual
    for (let day = 1; day <= ultimoDiaMes.getDate(); day++) {
      const currentDate = new Date(year, month, day);
      const fechaIso = this.formatearFechaISO(currentDate);
      const infoDia = datosMes[fechaIso];

      dias.push({
        fechaIso,
        numeroDia: day,
        esMesActual: true,
        esHoy: fechaIso === hoyIso,
        tieneMenu: !!infoDia && infoDia.estado === 'publicado',
        servicios: infoDia ? infoDia.servicios : 0
      });
    }

    return dias;
  });

  // Helpers de texto y formato
  get tituloEncabezado(): string {
    const fecha = this.fechaActual();
    const vista = this.vistaActual();

    if (vista === 'dia') {
      return fecha.toLocaleDateString('es-ES', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    } else if (vista === 'semana') {
      const lunes = this.obtenerLunes(fecha);
      const domingo = new Date(lunes);
      domingo.setDate(domingo.getDate() + 6);
      return `Semana del ${lunes.getDate()} al ${domingo.getDate()} de ${domingo.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}`;
    } else {
      return fecha.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    }
  }

  private obtenerLunes(d: Date): Date {
    const date = new Date(d);
    const day = date.getDay();
    const diff = date.getDate() - day + (day === 0 ? -6 : 1);
    return new Date(date.setDate(diff));
  }

  private formatearFechaISO(fecha: Date): string {
    const yyyy = fecha.getFullYear();
    const mm = String(fecha.getMonth() + 1).padStart(2, '0');
    const dd = String(fecha.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
}