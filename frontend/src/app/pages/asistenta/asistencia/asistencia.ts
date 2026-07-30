import { CommonModule } from '@angular/common';

import {
  ChangeDetectorRef,
  Component,
  HostListener,
  OnDestroy,
  OnInit
} from '@angular/core';

import {
  FormsModule
} from '@angular/forms';

import {
  HttpClient,
  HttpErrorResponse,
  HttpHeaders,
  HttpParams
} from '@angular/common/http';

import {
  Router
} from '@angular/router';

import {
  Subject,
  Subscription,
  finalize,
  takeUntil
} from 'rxjs';

import Swal from 'sweetalert2';

import {
  environment
} from '../../../../environments/environment';

import {
  AuthService
} from '../../../core/services/auth';

/* =========================================================
   TIPOS
========================================================= */

type EstadoVisualAsistencia =
  | 'sin_marcar'
  | 'presente'
  | 'ausente'
  | 'justificado';

type EstadoBaseAsistencia =
  | 'presente'
  | 'falta_injustificada'
  | 'falta_justificada'
  | null;

/* =========================================================
   INTERFACES
========================================================= */

interface JornadaAsistencia {
  fecha: string;
  servicio: 'desayuno' | 'almuerzo';

  estado:
    | 'nueva'
    | 'incompleta'
    | 'completa';

  registrada: boolean;
  completa: boolean;

  puedeEditar?: boolean;
  fechaActual?: string;
}

interface ResumenAsistencia {
  totalProgramados: number;
  presentes: number;
  ausentes: number;
  justificados: number;
  sinMarcar: number;
  marcados: number;
  porcentajeAsistencia: number;
  porcentajeRegistro: number;
}

interface OpcionCatalogo {
  valor: string;
  etiqueta: string;
}

interface EscuelaCatalogo {
  id: number;
  nombre: string;
  cantidadBecarios: number;
}

interface CatalogosAsistencia {
  servicios: OpcionCatalogo[];
  estados: OpcionCatalogo[];
  escuelas: EscuelaCatalogo[];
}

interface AsistenciaBecario {
  idRegistro: number | null;
  registrada: boolean;

  estado: EstadoVisualAsistencia;
  estadoBase: EstadoBaseAsistencia;

  hora: string | null;
  observacion: string | null;

  fechaRegistro: string | null;

  registradoPor: number | null;
  codigoRegistrador: string | null;

  actualizadoPor: number | null;
  codigoActualizador: string | null;

  actualizadoAt: string | null;

  editable: boolean;
  bloqueadoPorJustificacion: boolean;
}

interface JustificacionBecario {
  existe: boolean;
  id: number | null;

  estado: string | null;
  tipo: string | null;
  motivo: string | null;

  fechaSubida: string | null;
  fechaRevision: string | null;

  plazoCumplido: boolean | null;
  observacionesRevision: string | null;
}

interface BecarioAsistencia {
  idBecario: number;
  codigoBecario: string;

  idEstudiante: number;
  codigoUniversitario: string;

  dni: string;

  nombres: string;
  apellidoPaterno: string;
  apellidoMaterno: string;
  nombreCompleto: string;

  iniciales: string;

  sexo: string | null;
  cicloActual: number | null;
  promedioPonderado: number | null;

  escuela: {
    id: number | null;
    nombre: string;
  };

  facultad: {
    id: number | null;
    nombre: string;
  };

  beneficio: {
    estado: string | null;

    fechaInicio: string | null;
    fechaFin: string | null;
    fechaRetiro: string | null;

    desayuno: boolean;
    almuerzo: boolean;
  };

  asistencia: AsistenciaBecario;
  justificacion: JustificacionBecario;
}

interface RespuestaJornada {
  ok: boolean;

  jornada: JornadaAsistencia;
  resumen: ResumenAsistencia;
  catalogos: CatalogosAsistencia;

  becarios: BecarioAsistencia[];
}

interface RegistroGuardado {
  id: number;
  idBecario: number;

  fecha: string;
  servicio: string;

  estadoBase: string;
  estado: EstadoVisualAsistencia;

  hora: string | null;
  observacion: string | null;

  fechaRegistro: string | null;
  actualizadoAt: string | null;
}

interface AlertaRetiro {
  idBecario: number;
  codigoBecario: string;
  nombreCompleto: string;

  faltasConsecutivas: number;
  faltasMes: number;

  requiereRevision: boolean;
  causales: string[];
}

interface RespuestaGuardado {
  ok: boolean;
  mensaje: string;

  jornada: JornadaAsistencia;
  resumen: ResumenAsistencia;

  guardado: {
    cantidad: number;
    finalizarJornada: boolean;
    registros: RegistroGuardado[];
  };

  alertasRetiro: AlertaRetiro[];

  becarios: BecarioAsistencia[];
}

interface EstadoOriginal {
  estado: EstadoVisualAsistencia;
  estadoBase: EstadoBaseAsistencia;

  hora: string | null;
  observacion: string | null;

  registrada: boolean;
}

interface ItemPaginacion {
  tipo: 'pagina' | 'separador';
  valor?: number;
}

/* =========================================================
   COMPONENTE
========================================================= */

@Component({
  selector: 'app-asistencia',

  standalone: true,

  imports: [
    CommonModule,
    FormsModule
  ],

  templateUrl: './asistencia.html',
  styleUrl: './asistencia.scss'
})
export class AsistenciaComponent
  implements OnInit, OnDestroy {

  private readonly api =
    environment.apiUrl.replace(
      /\/$/,
      ''
    );

  private readonly destroy$ =
    new Subject<void>();

  private jornadaSubscription?:
    Subscription;

  private numeroPeticion = 0;

  private componenteDestruido =
    false;

  private readonly estadoOriginal =
    new Map<
      number,
      EstadoOriginal
    >();

  /* =======================================================
     CONTEXTO DE LA JORNADA
  ======================================================= */

  fechaHoy = '';
  fechaSeleccionada = '';

  servicioSeleccionado:
    'desayuno' | 'almuerzo' =
    'desayuno';

  jornada:
    JornadaAsistencia | null =
    null;

  /* =======================================================
     CARGA
  ======================================================= */

  cargandoInicial = true;
  cargandoTabla = false;
  guardando = false;

  errorCarga = false;

  mensajeErrorCarga =
    'No fue posible cargar el control de asistencia.';

  /* =======================================================
     INFORMACIÓN
  ======================================================= */

  resumen: ResumenAsistencia = {
    totalProgramados: 0,
    presentes: 0,
    ausentes: 0,
    justificados: 0,
    sinMarcar: 0,
    marcados: 0,
    porcentajeAsistencia: 0,
    porcentajeRegistro: 0
  };

  catalogos:
    CatalogosAsistencia = {
      servicios: [
        {
          valor: 'desayuno',
          etiqueta: 'Desayuno'
        },
        {
          valor: 'almuerzo',
          etiqueta: 'Almuerzo'
        }
      ],

      estados: [
        {
          valor: 'todos',
          etiqueta: 'Todos'
        },
        {
          valor: 'sin_marcar',
          etiqueta: 'Sin marcar'
        },
        {
          valor: 'presente',
          etiqueta: 'Presente'
        },
        {
          valor: 'ausente',
          etiqueta: 'Ausente'
        },
        {
          valor: 'justificado',
          etiqueta: 'Justificado'
        }
      ],

      escuelas: []
    };

  becarios:
    BecarioAsistencia[] = [];

  /* =======================================================
     FILTROS
  ======================================================= */

  buscar = '';

  escuelaFiltro:
    number | 'todos' =
    'todos';

  estadoFiltro = 'todos';

  /* =======================================================
     PAGINACIÓN LOCAL
  ======================================================= */

  pagina = 1;
  limite = 5;

  readonly limitesDisponibles = [
    5,
    10,
    25,
    50
  ];

  /* =======================================================
     MODAL DE OBSERVACIÓN
  ======================================================= */

  modalObservacionAbierto =
    false;

  idBecarioObservacion:
    number | null =
    null;

  nombreBecarioObservacion = '';

  observacionTemporal = '';

  observacionSoloLectura =
    false;

  readonly maximoObservacion =
    300;

  constructor(
    private readonly http:
      HttpClient,

    private readonly auth:
      AuthService,

    private readonly router:
      Router,

    private readonly cdr:
      ChangeDetectorRef
  ) {}

  /* =======================================================
     CICLO DE VIDA
  ======================================================= */

  ngOnInit(): void {
    this.fechaHoy =
      this.obtenerFechaActualPeru();

    this.fechaSeleccionada =
      this.fechaHoy;

    this.cargarJornada();
  }

  ngOnDestroy(): void {
    this.componenteDestruido =
      true;

    this.jornadaSubscription
      ?.unsubscribe();

    this.destroy$.next();
    this.destroy$.complete();

    document.body.style.overflow =
      '';
  }

  @HostListener(
    'document:keydown.escape'
  )
  alPresionarEscape(): void {
    if (
      this.modalObservacionAbierto
    ) {
      this.cerrarModalObservacion();
    }
  }

  /* =======================================================
     DETECCIÓN DE CAMBIOS
  ======================================================= */

  private actualizarVista(): void {
    if (
      this.componenteDestruido
    ) {
      return;
    }

    this.cdr.markForCheck();
  }

  /* =======================================================
     AUTENTICACIÓN
  ======================================================= */

  private obtenerHeaders():
    HttpHeaders {
    const token =
      this.auth.obtenerToken();

    return new HttpHeaders({
      Authorization:
        `Bearer ${token || ''}`
    });
  }

  private manejarSesionExpirada():
    void {
    this.auth.cerrarSesion();

    Swal.fire({
      icon: 'warning',

      title:
        'Sesión finalizada',

      text:
        'Tu sesión ha expirado. Inicia sesión nuevamente.',

      confirmButtonText:
        'Aceptar',

      confirmButtonColor:
        '#2563eb',

      allowOutsideClick:
        false,

      allowEscapeKey:
        false,

      background:
        '#ffffff',

      color:
        '#1e293b'
    }).then(() => {
      this.router.navigate([
        '/login'
      ]);
    });
  }

  private procesarError(
    error: HttpErrorResponse,
    titulo: string,
    mostrarAlerta = true
  ): void {
    console.error(
      titulo,
      error
    );

    if (
      error.status === 401
    ) {
      this.manejarSesionExpirada();
      return;
    }

    if (
      error.status === 403
    ) {
      if (mostrarAlerta) {
        Swal.fire({
          icon: 'error',

          title:
            'Acceso restringido',

          text:
            error.error?.mensaje ||
            'No tienes autorización para realizar esta acción.',

          confirmButtonText:
            'Aceptar',

          confirmButtonColor:
            '#2563eb',

          background:
            '#ffffff',

          color:
            '#1e293b'
        });
      }

      return;
    }

    const mensaje =
      error.error?.mensaje ||
      (
        error.status === 0
          ? 'No se pudo establecer conexión con el servidor.'
          : 'No fue posible completar la operación.'
      );

    if (mostrarAlerta) {
      Swal.fire({
        icon: 'error',

        title: titulo,

        text: mensaje,

        confirmButtonText:
          'Aceptar',

        confirmButtonColor:
          '#2563eb',

        background:
          '#ffffff',

        color:
          '#1e293b'
      });
    }
  }

  /* =======================================================
     CARGAR JORNADA
  ======================================================= */

  cargarJornada(
    silencioso = false
  ): void {
    const idPeticion =
      ++this.numeroPeticion;

    this.jornadaSubscription
      ?.unsubscribe();

    if (!silencioso) {
      if (
        this.becarios.length ===
        0
      ) {
        this.cargandoInicial =
          true;
      } else {
        this.cargandoTabla =
          true;
      }

      this.errorCarga = false;
    }

    this.actualizarVista();

    const params =
      new HttpParams()
        .set(
          'fecha',
          this.fechaSeleccionada
        )
        .set(
          'servicio',
          this.servicioSeleccionado
        );

    this.jornadaSubscription =
      this.http
        .get<RespuestaJornada>(
          `${this.api}/asistenta/asistencia`,
          {
            headers:
              this.obtenerHeaders(),

            params
          }
        )
        .pipe(
          takeUntil(
            this.destroy$
          ),

          finalize(() => {
            if (
              idPeticion ===
              this.numeroPeticion
            ) {
              this.cargandoInicial =
                false;

              this.cargandoTabla =
                false;

              this.actualizarVista();
            }
          })
        )
        .subscribe({
          next: (respuesta) => {
            if (
              idPeticion !==
              this.numeroPeticion
            ) {
              return;
            }

            this.jornada =
              respuesta.jornada;

            this.resumen =
              respuesta.resumen;

            this.catalogos =
              respuesta.catalogos;

            this.becarios =
              Array.isArray(
                respuesta.becarios
              )
                ? respuesta.becarios
                : [];

            this.guardarEstadoOriginal();

            this.buscar = '';
            this.escuelaFiltro =
              'todos';

            this.estadoFiltro =
              'todos';

            this.pagina = 1;

            this.errorCarga =
              false;

            this.actualizarVista();
          },

          error: (
            error:
              HttpErrorResponse
          ) => {
            if (
              idPeticion !==
              this.numeroPeticion
            ) {
              return;
            }

            if (!silencioso) {
              this.errorCarga =
                true;

              this.mensajeErrorCarga =
                error.error?.mensaje ||
                'No fue posible cargar el control de asistencia.';
            }

            this.actualizarVista();

            this.procesarError(
              error,
              'No se pudo cargar la asistencia',
              false
            );
          }
        });
  }

  reintentarCarga(): void {
    this.cargarJornada();
  }

  /* =======================================================
     CAMBIO DE FECHA Y SERVICIO
  ======================================================= */

  async solicitarCambioFecha(
    nuevaFecha: string
  ): Promise<void> {
    if (
      !nuevaFecha ||
      nuevaFecha ===
        this.fechaSeleccionada
    ) {
      return;
    }

    const continuar =
      await this.confirmarPerdidaCambios(
        '¿Cambiar la fecha?',
        'Hay cambios de asistencia sin guardar. Al cambiar la fecha se perderán las modificaciones realizadas.',
        'Sí, cambiar fecha'
      );

    if (!continuar) {
      this.actualizarVista();
      return;
    }

    this.fechaSeleccionada =
      nuevaFecha;

    this.cargarJornada();
  }

  async solicitarCambioServicio(
    nuevoServicio:
      'desayuno' |
      'almuerzo'
  ): Promise<void> {
    if (
      !nuevoServicio ||
      nuevoServicio ===
        this.servicioSeleccionado
    ) {
      return;
    }

    const continuar =
      await this.confirmarPerdidaCambios(
        '¿Cambiar el servicio?',
        `Hay cambios de asistencia sin guardar en ${this.servicioEtiqueta.toLowerCase()}. Al continuar se perderán las modificaciones realizadas.`,
        'Sí, cambiar servicio'
      );

    if (!continuar) {
      this.actualizarVista();
      return;
    }

    this.servicioSeleccionado =
      nuevoServicio;

    this.cargarJornada();
  }

  private async confirmarPerdidaCambios(
    titulo: string,
    mensaje: string,
    confirmarTexto: string
  ): Promise<boolean> {
    if (!this.hayCambios) {
      return true;
    }

    const resultado =
      await Swal.fire({
        icon: 'warning',

        title: titulo,
        text: mensaje,

        showCancelButton:
          true,

        confirmButtonText:
          confirmarTexto,

        cancelButtonText:
          'Seguir editando',

        confirmButtonColor:
          '#2563eb',

        cancelButtonColor:
          '#64748b',

        reverseButtons:
          true,

        background:
          '#ffffff',

        color:
          '#1e293b'
      });

    return resultado.isConfirmed;
  }

  /* =======================================================
     FILTROS LOCALES
  ======================================================= */

  alCambiarBusqueda(
    valor: string
  ): void {
    this.buscar =
      valor || '';

    this.pagina = 1;

    this.actualizarVista();
  }

  alCambiarEscuela(
    valor:
      number |
      'todos'
  ): void {
    this.escuelaFiltro =
      valor;

    this.pagina = 1;

    this.actualizarVista();
  }

  alCambiarEstadoFiltro(
    valor: string
  ): void {
    this.estadoFiltro =
      valor || 'todos';

    this.pagina = 1;

    this.actualizarVista();
  }

  limpiarFiltros(): void {
    this.buscar = '';
    this.escuelaFiltro =
      'todos';

    this.estadoFiltro =
      'todos';

    this.pagina = 1;

    this.actualizarVista();
  }

  get hayFiltrosActivos():
    boolean {
    return Boolean(
      this.buscar.trim() ||
      this.escuelaFiltro !==
        'todos' ||
      this.estadoFiltro !==
        'todos'
    );
  }

  get becariosFiltrados():
    BecarioAsistencia[] {
    const texto =
      this.buscar
        .trim()
        .toLowerCase();

    return this.becarios.filter(
      (becario) => {
        const coincideTexto =
          !texto ||
          becario.nombreCompleto
            .toLowerCase()
            .includes(texto) ||
          becario.codigoUniversitario
            .toLowerCase()
            .includes(texto) ||
          becario.codigoBecario
            .toLowerCase()
            .includes(texto) ||
          becario.dni
            .toLowerCase()
            .includes(texto);

        const coincideEscuela =
          this.escuelaFiltro ===
            'todos' ||
          becario.escuela.id ===
            Number(
              this.escuelaFiltro
            );

        const coincideEstado =
          this.estadoFiltro ===
            'todos' ||
          becario.asistencia
            .estado ===
            this.estadoFiltro;

        return (
          coincideTexto &&
          coincideEscuela &&
          coincideEstado
        );
      }
    );
  }

  /* =======================================================
     PAGINACIÓN
  ======================================================= */

  get totalFiltrados():
    number {
    return this
      .becariosFiltrados
      .length;
  }

  get totalPaginas():
    number {
    if (
      this.totalFiltrados ===
      0
    ) {
      return 0;
    }

    return Math.ceil(
      this.totalFiltrados /
      this.limite
    );
  }

  get becariosPaginados():
    BecarioAsistencia[] {
    const inicio =
      (
        this.pagina - 1
      ) *
      this.limite;

    return this
      .becariosFiltrados
      .slice(
        inicio,
        inicio + this.limite
      );
  }

  get desde(): number {
    if (
      this.totalFiltrados ===
      0
    ) {
      return 0;
    }

    return (
      (
        this.pagina - 1
      ) *
      this.limite
    ) + 1;
  }

  get hasta(): number {
    return Math.min(
      this.pagina *
        this.limite,

      this.totalFiltrados
    );
  }

  cambiarLimite(
    nuevoLimite: number
  ): void {
    this.limite =
      Number(
        nuevoLimite
      );

    this.pagina = 1;

    this.actualizarVista();
  }

  irPagina(
    pagina:
      number |
      undefined
  ): void {
    if (
      !pagina ||
      pagina < 1 ||
      pagina >
        this.totalPaginas ||
      pagina ===
        this.pagina
    ) {
      return;
    }

    this.pagina =
      pagina;

    this.actualizarVista();
  }

  paginaAnterior(): void {
    this.irPagina(
      this.pagina - 1
    );
  }

  paginaSiguiente(): void {
    this.irPagina(
      this.pagina + 1
    );
  }

  get itemsPaginacion():
    ItemPaginacion[] {
    const total =
      this.totalPaginas;

    const actual =
      this.pagina;

    if (total === 0) {
      return [];
    }

    if (total <= 7) {
      return Array.from(
        {
          length: total
        },
        (_, indice) => ({
          tipo:
            'pagina' as const,

          valor:
            indice + 1
        })
      );
    }

    const items:
      ItemPaginacion[] = [
        {
          tipo: 'pagina',
          valor: 1
        }
      ];

    if (actual > 4) {
      items.push({
        tipo:
          'separador'
      });
    }

    const inicio =
      Math.max(
        2,
        actual - 1
      );

    const fin =
      Math.min(
        total - 1,
        actual + 1
      );

    for (
      let numero =
        inicio;

      numero <= fin;

      numero++
    ) {
      items.push({
        tipo:
          'pagina',

        valor:
          numero
      });
    }

    if (
      actual <
      total - 3
    ) {
      items.push({
        tipo:
          'separador'
      });
    }

    items.push({
      tipo:
        'pagina',

      valor:
        total
    });

    return items;
  }

  /* =======================================================
     MARCAR ESTADO
  ======================================================= */

  marcarEstado(
    becario:
      BecarioAsistencia,

    estado:
      'presente' |
      'ausente'
  ): void {
    if (
      this.guardando ||
      this.cargandoTabla ||
      !this.puedeEditarBecario(
        becario
      )
    ) {
      return;
    }

    if (
      becario.asistencia
        .estado ===
      estado
    ) {
      return;
    }

    const original =
      this.estadoOriginal.get(
        becario.idBecario
      );

    const nuevaHora =
      estado ===
      'presente'
        ? (
            original?.estado ===
              'presente' &&
            original.hora
              ? original.hora
              : this
                  .obtenerHoraActualPeru()
          )
        : null;

    const nuevaAsistencia:
      AsistenciaBecario = {
        ...becario.asistencia,

        estado,

        estadoBase:
          estado ===
          'presente'
            ? 'presente'
            : 'falta_injustificada',

        hora:
          nuevaHora
      };

    this.reemplazarBecario(
      becario.idBecario,
      {
        ...becario,

        asistencia:
          nuevaAsistencia
      }
    );

    this.recalcularResumenLocal();

    this.actualizarVista();
  }

  puedeEditarBecario(
    becario:
      BecarioAsistencia
  ): boolean {
    return Boolean(
      becario.asistencia
        .editable &&
      !becario.asistencia
        .bloqueadoPorJustificacion &&
      this.jornada
        ?.puedeEditar !==
        false
    );
  }

  /* =======================================================
     OBSERVACIÓN
  ======================================================= */

  abrirObservacion(
    becario:
      BecarioAsistencia
  ): void {
    this.idBecarioObservacion =
      becario.idBecario;

    this.nombreBecarioObservacion =
      becario.nombreCompleto;

    this.observacionTemporal =
      becario.asistencia
        .observacion ||
      '';

    this.observacionSoloLectura =
      !this.puedeEditarBecario(
        becario
      );

    this.modalObservacionAbierto =
      true;

    document.body.style.overflow =
      'hidden';

    this.actualizarVista();
  }

  cerrarModalObservacion():
    void {
    this.modalObservacionAbierto =
      false;

    this.idBecarioObservacion =
      null;

    this.nombreBecarioObservacion =
      '';

    this.observacionTemporal =
      '';

    this.observacionSoloLectura =
      false;

    document.body.style.overflow =
      '';

    this.actualizarVista();
  }

  guardarObservacion(): void {
    if (
      this.observacionSoloLectura ||
      !this.idBecarioObservacion
    ) {
      this.cerrarModalObservacion();
      return;
    }

    const becario =
      this.becarios.find(
        (item) =>
          item.idBecario ===
          this.idBecarioObservacion
      );

    if (!becario) {
      this.cerrarModalObservacion();
      return;
    }

    const observacion =
      this.observacionTemporal
        .trim()
        .slice(
          0,
          this.maximoObservacion
        );

    this.reemplazarBecario(
      becario.idBecario,
      {
        ...becario,

        asistencia: {
          ...becario.asistencia,

          observacion:
            observacion ||
            null
        }
      }
    );

    this.cerrarModalObservacion();

    this.actualizarVista();
  }

  /* =======================================================
     CAMBIOS
  ======================================================= */

  private guardarEstadoOriginal():
    void {
    this.estadoOriginal.clear();

    for (
      const becario
      of this.becarios
    ) {
      this.estadoOriginal.set(
        becario.idBecario,
        {
          estado:
            becario
              .asistencia
              .estado,

          estadoBase:
            becario
              .asistencia
              .estadoBase,

          hora:
            becario
              .asistencia
              .hora,

          observacion:
            becario
              .asistencia
              .observacion,

          registrada:
            becario
              .asistencia
              .registrada
        }
      );
    }
  }

  estaModificado(
    becario:
      BecarioAsistencia
  ): boolean {
    const original =
      this.estadoOriginal.get(
        becario.idBecario
      );

    if (!original) {
      return true;
    }

    return (
      original.estado !==
        becario.asistencia
          .estado ||

      (
        original.observacion ||
        ''
      ) !==
      (
        becario.asistencia
          .observacion ||
        ''
      )
    );
  }

  get hayCambios():
    boolean {
    return this.becarios.some(
      (becario) =>
        this.estaModificado(
          becario
        )
    );
  }

  get cantidadCambios():
    number {
    return this.becarios.filter(
      (becario) =>
        this.estaModificado(
          becario
        )
    ).length;
  }

  async descartarCambios():
    Promise<void> {
    if (
      !this.hayCambios ||
      this.guardando
    ) {
      return;
    }

    const confirmacion =
      await Swal.fire({
        icon: 'warning',

        title:
          '¿Descartar cambios?',

        text:
          'Se restaurará la asistencia previamente guardada.',

        showCancelButton:
          true,

        confirmButtonText:
          'Sí, descartar',

        cancelButtonText:
          'Seguir editando',

        confirmButtonColor:
          '#2563eb',

        cancelButtonColor:
          '#64748b',

        reverseButtons:
          true,

        background:
          '#ffffff',

        color:
          '#1e293b'
      });

    if (
      !confirmacion.isConfirmed
    ) {
      return;
    }

    this.becarios =
      this.becarios.map(
        (becario) => {
          const original =
            this.estadoOriginal.get(
              becario.idBecario
            );

          if (!original) {
            return becario;
          }

          return {
            ...becario,

            asistencia: {
              ...becario.asistencia,

              estado:
                original.estado,

              estadoBase:
                original.estadoBase,

              hora:
                original.hora,

              observacion:
                original.observacion,

              registrada:
                original.registrada
            }
          };
        }
      );

    this.recalcularResumenLocal();

    this.actualizarVista();

    Swal.fire({
      icon: 'success',

      title:
        'Cambios descartados',

      text:
        'Se restauró la información previamente guardada.',

      timer: 1500,

      timerProgressBar:
        true,

      showConfirmButton:
        false,

      background:
        '#ffffff',

      color:
        '#1e293b'
    });
  }

  /* =======================================================
     GUARDAR ASISTENCIA
  ======================================================= */

  async guardarAsistencia():
    Promise<void> {
    if (
      this.guardando ||
      !this.hayCambios
    ) {
      return;
    }

    const registros =
      this.becarios
        .filter(
          (becario) =>
            this.estaModificado(
              becario
            ) &&
            this.puedeEditarBecario(
              becario
            )
        )
        .map(
          (becario) => ({
            idBecario:
              becario.idBecario,

            estado:
              becario.asistencia
                .estado ===
              'presente'
                ? 'presente'
                : 'ausente',

            observacion:
              becario.asistencia
                .observacion ||
              null
          })
        );

    if (
      registros.length ===
      0
    ) {
      await Swal.fire({
        icon: 'info',

        title:
          'Sin cambios editables',

        text:
          'No existen registros disponibles para guardar desde esta pantalla.',

        confirmButtonText:
          'Aceptar',

        confirmButtonColor:
          '#2563eb',

        background:
          '#ffffff',

        color:
          '#1e293b'
      });

      return;
    }

    const cantidadCambios =
      registros.length;

    const cambiosPresentes =
      registros.filter(
        (registro) =>
          registro.estado ===
          'presente'
      ).length;

    const cambiosAusentes =
      registros.filter(
        (registro) =>
          registro.estado ===
          'ausente'
      ).length;

    const confirmacion =
      await Swal.fire({
        icon: 'question',

        title:
          'Guardar cambios de asistencia',

        html: `
          <div class="attendance-confirmation">
            <p>
              Se guardarán únicamente ${cantidadCambios} ${cantidadCambios === 1 ? 'cambio pendiente' : 'cambios pendientes'} de
              <strong>${this.servicioEtiqueta.toLowerCase()}</strong>
              correspondiente al
              <strong>${this.fechaResumen}</strong>.
            </p>

            <div class="attendance-confirmation-grid">
            </div>
          </div>
        `,

        showCancelButton:
          true,

        confirmButtonText:
          cantidadCambios === 1
            ? 'Guardar cambio'
            : 'Guardar cambios',

        cancelButtonText:
          'Cancelar',

        confirmButtonColor:
          '#2563eb',

        cancelButtonColor:
          '#64748b',

        reverseButtons:
          true,

        background:
          '#ffffff',

        color:
          '#1e293b'
      });

    if (
      !confirmacion.isConfirmed
    ) {
      return;
    }

    this.guardando = true;

    this.actualizarVista();

    Swal.fire({
      title:
        'Guardando cambios de asistencia',

      text:
        'Espere un momento mientras se guardan los cambios seleccionados.',

      allowOutsideClick:
        false,

      allowEscapeKey:
        false,

      showConfirmButton:
        false,

      background:
        '#ffffff',

      color:
        '#1e293b',

      didOpen: () => {
        Swal.showLoading();
      }
    });

    this.http
      .post<RespuestaGuardado>(
        `${this.api}/asistenta/asistencia/guardar`,

        {
          fecha:
            this.fechaSeleccionada,

          servicio:
            this.servicioSeleccionado,

          finalizarJornada:
            false,

          registros
        },

        {
          headers:
            this.obtenerHeaders()
        }
      )
      .pipe(
        takeUntil(
          this.destroy$
        ),

        finalize(() => {
          this.guardando =
            false;

          this.actualizarVista();
        })
      )
      .subscribe({
        next: (respuesta) => {
          Swal.close();

          this.jornada = {
            ...(this.jornada || {
              fecha:
                this.fechaSeleccionada,

              servicio:
                this.servicioSeleccionado,

              estado:
                'incompleta',

              registrada:
                true,

              completa:
                false
            }),

            ...respuesta.jornada,

            puedeEditar:
              true,

            fechaActual:
              this.fechaHoy
          };

          this.resumen =
            respuesta.resumen;

          this.becarios =
            Array.isArray(
              respuesta.becarios
            )
              ? respuesta.becarios
              : [];

          this.guardarEstadoOriginal();

          this.ajustarPaginaActual();

          this.actualizarVista();

          const alertas =
            respuesta
              .alertasRetiro ||
            [];

          const textoAlertas =
            alertas.length > 0
              ? ` Se detectaron ${alertas.length} caso(s) que requieren revisión por acumulación de faltas.`
              : '';

          Swal.fire({
            icon: 'success',

            title:
              'Cambios guardados',

            text:
              `${respuesta.mensaje}${textoAlertas}`,

            confirmButtonText:
              'Aceptar',

            confirmButtonColor:
              '#2563eb',

            background:
              '#ffffff',

            color:
              '#1e293b'
          });
        },

        error: (
          error:
            HttpErrorResponse
        ) => {
          Swal.close();

          this.actualizarVista();

          if (
            error.error?.codigo ===
            'REGISTROS_NO_EDITABLES'
          ) {
            const mensaje =
              error.error?.mensaje ||
              'Algunas asistencias no pueden modificarse.';

            const detalles =
              this.obtenerDetalleErroresGuardado(
                error
              );

            Swal.fire({
              icon: 'error',

              title:
                'No se pudieron guardar algunos cambios',

              text:
                detalles
                  ? `${mensaje}\n\n${detalles}`
                  : mensaje,

              confirmButtonText:
                'Aceptar',

              confirmButtonColor:
                '#2563eb',

              background:
                '#ffffff',

              color:
                '#1e293b'
            });

            return;
          }

          this.procesarError(
            error,
            'No se pudo guardar la asistencia'
          );
        }
      });
  }

  private obtenerDetalleErroresGuardado(
    error: HttpErrorResponse
  ): string {
    const errores =
      error.error?.errores;

    if (!Array.isArray(errores)) {
      return '';
    }

    const detalles =
      errores
        .filter(
          (item) =>
            item &&
            Number.isFinite(
              Number(item.idBecario)
            ) &&
            typeof item.motivo ===
            'string' &&
            item.motivo.trim().length > 0
        )
        .slice(0, 5)
        .map((item) => {
          const idBecario =
            Number(item.idBecario);

          const becario =
            this.becarios.find(
              (registro) =>
                registro.idBecario ===
                idBecario
            );

          const nombre =
            becario?.nombreCompleto ||
            `Becario ID ${idBecario}`;

          return `${nombre}: ${item.motivo.trim()}`;
        });

    const adicionales =
      errores.length -
      detalles.length;

    if (adicionales > 0) {
      detalles.push(
        `Y ${adicionales} registro(s) adicional(es).`
      );
    }

    return detalles.join('\n');
  }

  /* =======================================================
     RESUMEN LOCAL
  ======================================================= */

  private recalcularResumenLocal():
    void {
    const resumen:
      ResumenAsistencia = {
        totalProgramados:
          this.becarios.length,

        presentes:
          0,

        ausentes:
          0,

        justificados:
          0,

        sinMarcar:
          0,

        marcados:
          0,

        porcentajeAsistencia:
          0,

        porcentajeRegistro:
          0
      };

    for (
      const becario
      of this.becarios
    ) {
      switch (
        becario.asistencia
          .estado
      ) {
        case 'presente':

          resumen.presentes +=
            1;

          break;

        case 'ausente':

          resumen.ausentes +=
            1;

          break;

        case 'justificado':

          resumen.justificados +=
            1;

          break;

        default:

          resumen.sinMarcar +=
            1;
      }
    }

    resumen.marcados =
      resumen.totalProgramados -
      resumen.sinMarcar;

    if (
      resumen.totalProgramados >
      0
    ) {
      resumen
        .porcentajeAsistencia =
        Number(
          (
            (
              resumen.presentes /
              resumen
                .totalProgramados
            ) *
            100
          ).toFixed(1)
        );

      resumen
        .porcentajeRegistro =
        Number(
          (
            (
              resumen.marcados /
              resumen
                .totalProgramados
            ) *
            100
          ).toFixed(1)
        );
    }

    this.resumen =
      resumen;
  }

  /* =======================================================
     UTILIDADES INTERNAS
  ======================================================= */

  private reemplazarBecario(
    idBecario: number,
    nuevoBecario:
      BecarioAsistencia
  ): void {
    this.becarios =
      this.becarios.map(
        (becario) =>
          becario.idBecario ===
          idBecario
            ? nuevoBecario
            : becario
      );
  }

  private ajustarPaginaActual():
    void {
    if (
      this.totalPaginas ===
      0
    ) {
      this.pagina = 1;
      return;
    }

    if (
      this.pagina >
      this.totalPaginas
    ) {
      this.pagina =
        this.totalPaginas;
    }
  }

  /* =======================================================
     GETTERS VISUALES
  ======================================================= */

  get servicioEtiqueta():
    string {
    return (
      this.catalogos
        .servicios
        .find(
          (servicio) =>
            servicio.valor ===
            this
              .servicioSeleccionado
        )
        ?.etiqueta ||
      (
        this.servicioSeleccionado ===
        'desayuno'
          ? 'Desayuno'
          : 'Almuerzo'
      )
    );
  }

  get fechaResumen():
    string {
    return this.formatearFecha(
      this.fechaSeleccionada
    );
  }

  get estadoJornadaEtiqueta():
    string {
    if (
      this.jornada?.estado ===
      'completa'
    ) {
      return 'Jornada completa';
    }

    if (
      this.jornada?.estado ===
      'incompleta'
    ) {
      return 'Registro incompleto';
    }

    return 'Nueva asistencia';
  }

  get claseEstadoJornada():
    string {
    if (
      this.jornada?.estado ===
      'completa'
    ) {
      return 'complete';
    }

    if (
      this.jornada?.estado ===
      'incompleta'
    ) {
      return 'incomplete';
    }

    return 'new';
  }

  /* =======================================================
     FORMATOS
  ======================================================= */

  private obtenerFechaActualPeru():
    string {
    const partes =
      new Intl.DateTimeFormat(
        'en-CA',
        {
          timeZone:
            'America/Lima',

          year:
            'numeric',

          month:
            '2-digit',

          day:
            '2-digit'
        }
      ).formatToParts(
        new Date()
      );

    const valores =
      Object.fromEntries(
        partes.map(
          (parte) => [
            parte.type,
            parte.value
          ]
        )
      );

    return (
      `${valores['year']}-` +
      `${valores['month']}-` +
      `${valores['day']}`
    );
  }

  private obtenerHoraActualPeru():
    string {
    const partes =
      new Intl.DateTimeFormat(
        'en-GB',
        {
          timeZone:
            'America/Lima',

          hour:
            '2-digit',

          minute:
            '2-digit',

          second:
            '2-digit',

          hour12:
            false
        }
      ).formatToParts(
        new Date()
      );

    const valores =
      Object.fromEntries(
        partes.map(
          (parte) => [
            parte.type,
            parte.value
          ]
        )
      );

    return (
      `${valores['hour']}:` +
      `${valores['minute']}:` +
      `${valores['second']}`
    );
  }

  formatearFecha(
    valor: string | null
  ): string {
    if (!valor) {
      return 'Sin fecha';
    }

    const fecha =
      valor.slice(
        0,
        10
      );

    const [
      anio,
      mes,
      dia
    ] = fecha
      .split('-')
      .map(Number);

    if (
      !anio ||
      !mes ||
      !dia
    ) {
      return valor;
    }

    return new Intl
      .DateTimeFormat(
        'es-PE',
        {
          day:
            '2-digit',

          month:
            '2-digit',

          year:
            'numeric'
        }
      )
      .format(
        new Date(
          anio,
          mes - 1,
          dia
        )
      );
  }

  formatearHora(
    valor: string | null
  ): string {
    if (!valor) {
      return 'Sin registro';
    }

    const [
      horaTexto,
      minutoTexto
    ] = valor.split(':');

    const hora =
      Number(
        horaTexto
      );

    const minuto =
      Number(
        minutoTexto
      );

    if (
      Number.isNaN(hora) ||
      Number.isNaN(minuto)
    ) {
      return valor;
    }

    const periodo =
      hora >= 12
        ? 'p. m.'
        : 'a. m.';

    const horaDoce =
      hora % 12 || 12;

    return (
      `${String(horaDoce)}` +
      `:${String(minuto).padStart(2, '0')} ` +
      periodo
    );
  }

  obtenerCicloRomano(
    ciclo: number | null
  ): string {
    const ciclos:
      Record<number, string> = {
        1: 'I',
        2: 'II',
        3: 'III',
        4: 'IV',
        5: 'V',
        6: 'VI',
        7: 'VII',
        8: 'VIII',
        9: 'IX',
        10: 'X'
      };

    if (!ciclo) {
      return '—';
    }

    return (
      ciclos[ciclo] ||
      String(ciclo)
    );
  }

  trackByBecario(
    _: number,
    becario:
      BecarioAsistencia
  ): number {
    return becario.idBecario;
  }
}
