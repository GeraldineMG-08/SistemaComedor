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
  debounceTime,
  distinctUntilChanged,
  finalize,
  forkJoin,
  interval,
  switchMap,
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

type PestanaRetiros =
  | 'casos'
  | 'historial';

type ServicioComedor =
  | 'desayuno'
  | 'almuerzo';

type EstadoRevisionCaso =
  | 'pendiente'
  | 'atendido'
  | 'descartado';

type CausalRetiro =
  | 'faltas_consecutivas'
  | 'faltas_acumuladas_mes'
  | 'ambas';

type OrigenRegistro =
  | 'calculado'
  | 'historico_importado';

type AccionCaso =
  | 'retirar-servicio'
  | 'descartar';

type ModoModal =
  | 'caso'
  | 'sancion';

/* =========================================================
   INTERFACES GENERALES
========================================================= */

interface OpcionCatalogo {
  valor: string;
  etiqueta: string;
}

interface EscuelaCatalogo {
  id: number;
  nombre: string;
  cantidadCasos: number;
}

interface TipoSancionCatalogo {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  esDefinitiva: boolean;
  retiraServicio: boolean;
}

interface CatalogosRetiros {
  estadosCasos: OpcionCatalogo[];
  servicios: OpcionCatalogo[];
  causales: OpcionCatalogo[];
  origenes: OpcionCatalogo[];
  periodos: OpcionCatalogo[];
  escuelas: EscuelaCatalogo[];
  tiposSanciones: TipoSancionCatalogo[];
  limites: number[];
}

interface Paginacion {
  pagina: number;
  limite: number;
  totalRegistros: number;
  totalPaginas: number;
  desde: number;
  hasta: number;
  tieneAnterior: boolean;
  tieneSiguiente: boolean;
}

interface ItemPaginacion {
  tipo:
    | 'pagina'
    | 'separador';

  valor?: number;
}

interface EscuelaBecario {
  id: number | null;
  nombre: string;
}

interface FacultadBecario {
  id: number | null;
  nombre: string;
}

/* =========================================================
   CASOS DEL LISTADO
========================================================= */

interface BecarioCasoListado {
  idBecario: number;
  idUsuario: number | null;
  idEstudiante: number;
  codigoBecario: string;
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
  estado: string | null;
  escuela: EscuelaBecario;
  facultad: FacultadBecario;
}

interface BeneficioCasoListado {
  desayuno: boolean;
  almuerzo: boolean;
  servicioEvaluadoHabilitado: boolean;
  tipoRetiroGeneral: string | null;
  fechaRetiroGeneral: string | null;
  retiradoPor: number | null;
}

interface CasoRetiroListado {
  idCaso: number;
  idContadorFaltas: number;
  becario: BecarioCasoListado;
  beneficio: BeneficioCasoListado;
  servicio: ServicioComedor;
  servicioEtiqueta: string;

  periodo: {
    mes: number;
    anio: number;
    valor: string;
    etiqueta: string;
  };

  faltas: {
    consecutivas: number;
    acumuladasMes: number;
  };

  causal: CausalRetiro | null;
  causalEtiqueta: string | null;
  alertaRetiro: boolean;
  estadoRevision: EstadoRevisionCaso;
  estadoRevisionEtiqueta: string;
  origen: OrigenRegistro;
  origenEtiqueta: string;
  fechaDeteccion: string | null;
  fechaRevision: string | null;
  ultimaRecalculacion: string | null;

  ultimaFalta: {
    idRegistro: number;
    fecha: string;
  } | null;

  justificacionesPendientes: {
    cantidad: number;
    existen: boolean;
  };

  revision: {
    revisadoPor: number | null;
    codigoRevisor: string | null;
    nombreRevisor: string | null;
    observacion: string | null;
  };

  sancion: {
    id: number;
    fecha: string;
    motivo: string;
    retiroServicio: boolean;
    tipo: {
      id: number;
      codigo: string;
      nombre: string;
    };
  } | null;

  bloqueos: {
    tieneJustificacionesPendientes: boolean;
    servicioYaRetirado: boolean;
    casoHistorico: boolean;
    casoYaResuelto: boolean;
    causalNoVigente: boolean;
  };

  permisos: {
    puedeRevisar: boolean;
    puedeRetirarServicio: boolean;
    puedeDescartar: boolean;
    soloLectura: boolean;
  };

  notificado: boolean;
}

interface ResumenCasos {
  casosDetectados: number;
  pendientesRevision: number;
  bloqueadosJustificacion: number;
  atendidos: number;
  descartados: number;
  suspendidosTemporales: number;
  retirados: number;
  retirosParciales: number;
}

interface RespuestaCasos {
  ok: boolean;
  resumen: ResumenCasos;
  filtrosDisponibles: CatalogosRetiros;
  filtrosAplicados: Record<string, string>;
  paginacion: Paginacion;
  casos: CasoRetiroListado[];
}

/* =========================================================
   HISTORIAL DEL LISTADO
========================================================= */

interface TipoSancionHistorial {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  esDefinitiva: boolean;
  retiraServicio: boolean;
}

interface SancionHistorial {
  idSancion: number;
  idContadorFaltas: number | null;
  fechaSancion: string;
  motivoDetallado: string;
  servicio: ServicioComedor | null;
  servicioEtiqueta: string | null;
  causal: CausalRetiro | null;
  causalEtiqueta: string | null;

  periodo: {
    mes: number;
    anio: number;
    valor: string;
    etiqueta: string;
  } | null;

  evidencia: {
    faltasConsecutivas: number | null;
    faltasAcumuladasMes: number | null;
  };

  retiroServicio: boolean;
  origenRegistro: OrigenRegistro;
  origenEtiqueta: string;
  tipoSancion: TipoSancionHistorial;
  becario: BecarioCasoListado;

  beneficioActual: {
    desayuno: boolean;
    almuerzo: boolean;
    tipoRetiroGeneral: string | null;
    fechaRetiroGeneral: string | null;
    retiradoPor: number | null;
  };

  responsable: {
    idUsuario: number | null;
    codigoUsuario: string | null;
    nombre: string | null;
  };
}

interface ResumenHistorial {
  total: number;
  retirosServicio: number;
  calculados: number;
  historicosImportados: number;
}

interface RespuestaHistorial {
  ok: boolean;
  resumen: ResumenHistorial;
  filtrosDisponibles: CatalogosRetiros;
  filtrosAplicados: Record<string, string>;
  paginacion: Paginacion;
  sanciones: SancionHistorial[];
}

/* =========================================================
   DETALLE DEL CASO
========================================================= */

interface ContadorDetalle {
  id: number;
  idBecario: number;
  servicio: ServicioComedor;
  servicioEtiqueta: string;
  mes: number;
  mesEtiqueta: string;
  anio: number;
  faltasConsecutivas: number;
  faltasAcumuladasMes: number;
  causalDetectada: CausalRetiro | null;
  causalEtiqueta: string | null;
  alertaRetiro: boolean;
  estadoRevision: EstadoRevisionCaso;
  estadoRevisionEtiqueta: string;
  fechaDeteccion: string | null;
  fechaRevision: string | null;
  revisadoPor: number | null;
  observacionRevision: string | null;
  notificado: boolean;
  origen: OrigenRegistro;
  ultimaRecalculacion: string | null;
}

interface BecarioDetalle {
  idBecario: number;
  idUsuario: number | null;
  codigoBecario: string;
  estado: string | null;
  tieneDesayuno: boolean;
  tieneAlmuerzo: boolean;
  servicioHabilitado: boolean;

  estudiante: {
    id: number | null;
    codigoUniversitario: string;
    dni: string;
    nombres: string;
    apellidoPaterno: string;
    apellidoMaterno: string;
    nombreCompleto: string;
    iniciales: string;
    cicloActual: number | null;
  };

  escuela: EscuelaBecario;
}

interface JustificacionAsistenciaDetalle {
  id: number;
  estado: string;
  tipo: string;
  fechaSolicitud: string | null;
  fechaRevision: string | null;
}

interface AsistenciaDetalle {
  id: number;
  fecha: string;
  servicio: ServicioComedor;
  estado: string;
  horaRegistro: string | null;
  observacion: string | null;
  fechaRegistro: string | null;
  registradoPor: number | null;
  actualizadoPor: number | null;
  actualizadoAt: string | null;
  justificacion: JustificacionAsistenciaDetalle | null;
}

interface JustificacionPendienteDetalle {
  idJustificacion: number;
  idRegistroAsistencia: number;
  tipo: string;
  motivo: string;
  fechaSubida: string;
  plazoCumplido: boolean;
  estado: string;
  fechaAsistencia: string;
  servicio: ServicioComedor;
  estadoAsistencia: string;
}

interface SancionAnteriorDetalle {
  id: number;
  idContadorFaltas: number | null;
  fechaSancion: string;
  motivoDetallado: string;
  sancionadoPor: number | null;
  codigoUsuarioSancionador: string | null;
  servicio: ServicioComedor | null;
  causal: CausalRetiro | null;
  causalEtiqueta: string | null;
  mes: number | null;
  anio: number | null;
  faltasConsecutivas: number | null;
  faltasAcumuladasMes: number | null;
  retiroServicio: boolean;
  origenRegistro: OrigenRegistro;
  tipoSancion: TipoSancionHistorial;
}

interface DetalleCaso {
  contador: ContadorDetalle;
  becario: BecarioDetalle;

  periodo: {
    mes: number;
    mesEtiqueta: string;
    anio: number;
  };

  evidencia: {
    faltasQueSustentanCausal: AsistenciaDetalle[];
    ultimaFalta: AsistenciaDetalle | null;

    resumenJustificaciones: {
      total: number;
      pendientes: number;
      aprobadas: number;
      rechazadas: number;
      vencidas: number;
    };

    justificacionesPendientes: {
      cantidad: number;
      existen: boolean;
      solicitudes: JustificacionPendienteDetalle[];
    };
  };

  bloqueos: {
    servicioYaRetirado: boolean;
    tieneJustificacionesPendientes: boolean;
    casoHistorico: boolean;
    casoYaResuelto: boolean;
    causalNoVigente: boolean;
  };

  puedeResolver: boolean;
}

interface RespuestaDetalleCaso {
  ok: boolean;
  caso: DetalleCaso;
}

interface RespuestaDetalleSancion {
  ok: boolean;
  sancion: SancionHistorial;
  caso: DetalleCaso | null;
}

interface RespuestaDecisionCaso {
  ok: boolean;
  mensaje: string;
  operacion: string;
  caso: DetalleCaso;
  beneficio?: {
    idBecario: number;
    estado: string;
    tieneDesayuno: boolean;
    tieneAlmuerzo: boolean;
    tipoRetiroGeneral: string | null;
    fechaRetiroGeneral: string | null;
    retiradoPor: number | null;
    retiroGeneral: boolean;
  };
}

/* =========================================================
   COMPONENTE
========================================================= */

@Component({
  selector: 'app-retiros-sanciones',

  standalone: true,

  imports: [
    CommonModule,
    FormsModule
  ],

  templateUrl:
    './retiros-sanciones.html',

  styleUrl:
    './retiros-sanciones.scss'
})
export class RetirosSanciones
  implements OnInit, OnDestroy {

  private readonly api =
    environment.apiUrl.replace(
      /\/$/,
      ''
    );

  private readonly destroy$ =
    new Subject<void>();

  private readonly buscarSubject =
    new Subject<string>();

  private listadoSubscription?:
    Subscription;

  private detalleSubscription?:
    Subscription;

  private decisionSubscription?:
    Subscription;

  private numeroPeticionListado = 0;
  private numeroPeticionDetalle = 0;

  private componenteDestruido =
    false;

  /* =======================================================
     PESTAÑAS
  ======================================================= */

  pestanaActiva:
    PestanaRetiros =
    'casos';

  /* =======================================================
     CARGA GENERAL
  ======================================================= */

  cargandoInicial = true;
  cargandoTabla = false;

  sincronizandoSilenciosamente =
    false;

  errorCarga = false;

  mensajeErrorCarga =
    'No fue posible cargar retiros y sanciones.';

  /* =======================================================
     DATOS
  ======================================================= */

  resumenCasos:
    ResumenCasos = {
      casosDetectados: 0,
      pendientesRevision: 0,
      bloqueadosJustificacion: 0,
      atendidos: 0,
      descartados: 0,
      suspendidosTemporales: 0,
      retirados: 0,
      retirosParciales: 0
    };

  resumenHistorial:
    ResumenHistorial = {
      total: 0,
      retirosServicio: 0,
      calculados: 0,
      historicosImportados: 0
    };

  catalogos:
    CatalogosRetiros = {
      estadosCasos: [
        {
          valor: 'todos',
          etiqueta: 'Todos los estados'
        },
        {
          valor: 'pendiente',
          etiqueta: 'Pendiente'
        },
        {
          valor: 'atendido',
          etiqueta: 'Atendido'
        },
        {
          valor: 'descartado',
          etiqueta: 'Descartado'
        }
      ],

      servicios: [
        {
          valor: 'todos',
          etiqueta: 'Todos los servicios'
        },
        {
          valor: 'desayuno',
          etiqueta: 'Desayuno'
        },
        {
          valor: 'almuerzo',
          etiqueta: 'Almuerzo'
        }
      ],

      causales: [
        {
          valor: 'todos',
          etiqueta: 'Todas las causales'
        }
      ],

      origenes: [
        {
          valor: 'todos',
          etiqueta: 'Todos los orígenes'
        }
      ],

      periodos: [
        {
          valor: 'todos',
          etiqueta: 'Todos los periodos'
        }
      ],

      escuelas: [],
      tiposSanciones: [],
      limites: [
        5,
        10,
        25,
        50
      ]
    };

  casos:
    CasoRetiroListado[] = [];

  sanciones:
    SancionHistorial[] = [];

  paginacion:
    Paginacion = {
      pagina: 1,
      limite: 5,
      totalRegistros: 0,
      totalPaginas: 0,
      desde: 0,
      hasta: 0,
      tieneAnterior: false,
      tieneSiguiente: false
    };

  /* =======================================================
     FILTROS
  ======================================================= */

  buscar = '';
  servicioFiltro = 'todos';
  causalFiltro = 'todos';
  estadoFiltro = 'pendiente';
  origenFiltro = 'todos';
  periodoFiltro = 'todos';

  escuelaFiltro:
    number | 'todos' =
    'todos';

  pagina = 1;
  limite = 5;

  /* =======================================================
     MODAL
  ======================================================= */

  modalAbierto = false;

  modoModal:
    ModoModal =
    'caso';

  cargandoDetalle = false;

  detalleCaso:
    DetalleCaso | null =
    null;

  detalleSancion:
    SancionHistorial | null =
    null;

  observacionRevision = '';

  private observacionOriginalModal =
    '';

  procesandoDecision = false;

  sincronizandoCasos = false;

  readonly maximoObservacion = 600;
  readonly minimoObservacion = 5;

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
    this.configurarBusqueda();
    this.configurarActualizacionAutomatica();
    this.cargarDatos();
  }

  ngOnDestroy(): void {
    this.componenteDestruido =
      true;

    this.listadoSubscription
      ?.unsubscribe();

    this.detalleSubscription
      ?.unsubscribe();

    this.decisionSubscription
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
      this.modalAbierto &&
      !this.procesandoDecision
    ) {
      void this.cerrarModal();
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
      title: 'Sesión finalizada',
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

    const mensaje =
      error.error?.mensaje ||
      (
        error.status === 0
          ? 'No se pudo establecer conexión con el servidor.'
          : 'No fue posible completar la operación.'
      );

    if (mostrarAlerta) {
      Swal.fire({
        icon:
          error.status === 409
            ? 'warning'
            : 'error',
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
     BUSCADOR Y ACTUALIZACIÓN AUTOMÁTICA
  ======================================================= */

  private configurarBusqueda():
    void {
    this.buscarSubject
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        takeUntil(
          this.destroy$
        )
      )
      .subscribe(() => {
        this.pagina = 1;
        this.cargarDatos();
      });
  }

  private configurarActualizacionAutomatica():
    void {
    interval(60000)
      .pipe(
        takeUntil(
          this.destroy$
        )
      )
      .subscribe(() => {
        const puedeActualizar =
          document.visibilityState ===
            'visible' &&
          !this.modalAbierto &&
          !this.procesandoDecision &&
          !this.cargandoInicial &&
          !this.cargandoTabla;

        if (puedeActualizar) {
          this.cargarDatos(true);
        }
      });
  }

  alCambiarBusqueda(
    valor: string
  ): void {
    this.buscar =
      valor || '';

    this.buscarSubject.next(
      this.buscar.trim()
    );

    this.actualizarVista();
  }

  /* =======================================================
     PESTAÑAS
  ======================================================= */

  cambiarPestana(
    pestana:
      PestanaRetiros
  ): void {
    if (
      pestana ===
      this.pestanaActiva
    ) {
      return;
    }

    this.pestanaActiva =
      pestana;

    this.pagina = 1;

    if (
      pestana === 'casos' &&
      this.estadoFiltro === 'todos'
    ) {
      this.estadoFiltro =
        'pendiente';
    }

    this.cargarDatos();
  }

  /* =======================================================
     CARGA DE LISTADOS
  ======================================================= */

  cargarDatos(
    silencioso = false
  ): void {
    if (
      this.pestanaActiva ===
      'casos'
    ) {
      this.cargarCasos(
        silencioso
      );
    } else {
      this.cargarHistorial(
        silencioso
      );
    }
  }

  private iniciarCarga(
    silencioso: boolean
  ): number {
    const idPeticion =
      ++this.numeroPeticionListado;

    this.listadoSubscription
      ?.unsubscribe();

    if (silencioso) {
      this.sincronizandoSilenciosamente =
        true;
    } else {
      const sinRegistros =
        this.pestanaActiva ===
        'casos'
          ? this.casos.length === 0
          : this.sanciones.length === 0;

      if (sinRegistros) {
        this.cargandoInicial =
          true;
      } else {
        this.cargandoTabla =
          true;
      }

      this.errorCarga =
        false;
    }

    this.actualizarVista();

    return idPeticion;
  }

  private finalizarCarga(
    idPeticion: number
  ): void {
    if (
      idPeticion !==
      this.numeroPeticionListado
    ) {
      return;
    }

    this.cargandoInicial =
      false;

    this.cargandoTabla =
      false;

    this.sincronizandoSilenciosamente =
      false;

    this.actualizarVista();
  }

  private construirParametros(
    incluirEstado: boolean
  ): HttpParams {
    let params =
      new HttpParams()
        .set(
          'buscar',
          this.buscar.trim()
        )
        .set(
          'servicio',
          this.servicioFiltro
        )
        .set(
          'causal',
          this.causalFiltro
        )
        .set(
          'origen',
          this.origenFiltro
        )
        .set(
          'periodo',
          this.periodoFiltro
        )
        .set(
          'escuela',
          String(
            this.escuelaFiltro
          )
        )
        .set(
          'pagina',
          String(this.pagina)
        )
        .set(
          'limite',
          String(this.limite)
        )
        .set(
          'direccion',
          'desc'
        );

    if (incluirEstado) {
      params = params
        .set(
          'estado',
          this.estadoFiltro
        )
        .set(
          'orden',
          'fecha_deteccion'
        );
    } else {
      params = params.set(
        'orden',
        'fecha_sancion'
      );
    }

    return params;
  }

  private cargarCasos(
    silencioso = false
  ): void {
    const idPeticion =
      this.iniciarCarga(
        silencioso
      );

    this.listadoSubscription =
      this.http
        .get<RespuestaCasos>(
          `${this.api}/asistenta/retiros-sanciones/casos`,
          {
            headers:
              this.obtenerHeaders(),
            params:
              this.construirParametros(
                true
              )
          }
        )
        .pipe(
          takeUntil(
            this.destroy$
          ),
          finalize(() => {
            this.finalizarCarga(
              idPeticion
            );
          })
        )
        .subscribe({
          next: (respuesta) => {
            if (
              idPeticion !==
              this.numeroPeticionListado
            ) {
              return;
            }

            this.resumenCasos =
              respuesta.resumen;

            this.catalogos =
              respuesta
                .filtrosDisponibles;

            this.paginacion =
              respuesta.paginacion;

            this.casos =
              Array.isArray(
                respuesta.casos
              )
                ? respuesta.casos
                : [];

            this.pagina =
              respuesta
                .paginacion
                .pagina;

            this.limite =
              respuesta
                .paginacion
                .limite;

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
              this.numeroPeticionListado
            ) {
              return;
            }

            if (!silencioso) {
              this.errorCarga =
                true;

              this.mensajeErrorCarga =
                error.error?.mensaje ||
                'No fue posible cargar los casos de retiro.';
            }

            this.procesarError(
              error,
              'No se pudieron cargar los casos',
              false
            );

            this.actualizarVista();
          }
        });
  }

  private cargarHistorial(
    silencioso = false
  ): void {
    const idPeticion =
      this.iniciarCarga(
        silencioso
      );

    this.listadoSubscription =
      this.http
        .get<RespuestaHistorial>(
          `${this.api}/asistenta/retiros-sanciones/historial`,
          {
            headers:
              this.obtenerHeaders(),
            params:
              this.construirParametros(
                false
              )
          }
        )
        .pipe(
          takeUntil(
            this.destroy$
          ),
          finalize(() => {
            this.finalizarCarga(
              idPeticion
            );
          })
        )
        .subscribe({
          next: (respuesta) => {
            if (
              idPeticion !==
              this.numeroPeticionListado
            ) {
              return;
            }

            this.resumenHistorial =
              respuesta.resumen;

            this.catalogos =
              respuesta
                .filtrosDisponibles;

            this.paginacion =
              respuesta.paginacion;

            this.sanciones =
              Array.isArray(
                respuesta.sanciones
              )
                ? respuesta.sanciones
                : [];

            this.pagina =
              respuesta
                .paginacion
                .pagina;

            this.limite =
              respuesta
                .paginacion
                .limite;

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
              this.numeroPeticionListado
            ) {
              return;
            }

            if (!silencioso) {
              this.errorCarga =
                true;

              this.mensajeErrorCarga =
                error.error?.mensaje ||
                'No fue posible cargar el historial de sanciones.';
            }

            this.procesarError(
              error,
              'No se pudo cargar el historial',
              false
            );

            this.actualizarVista();
          }
        });
  }

  reintentarCarga(): void {
    this.cargarDatos();
  }

  actualizarListado(): void {
    if (
      this.cargandoInicial ||
      this.cargandoTabla ||
      this.sincronizandoSilenciosamente ||
      this.sincronizandoCasos
    ) {
      return;
    }

    this.sincronizandoCasos =
      true;

    this.actualizarVista();

    this.http
      .post<{
        ok: boolean;
        cantidadRegularizados: number;
      }>(
        `${this.api}/asistenta/retiros-sanciones/sincronizar`,
        {},
        {
          headers:
            this.obtenerHeaders()
        }
      )
      .pipe(
        switchMap(() =>
          forkJoin({
            casos: this.http.get<RespuestaCasos>(
              `${this.api}/asistenta/retiros-sanciones/casos`,
              {
                headers:
                  this.obtenerHeaders(),
                params:
                  this.construirParametros(
                    true
                  )
              }
            ),
            historial: this.http.get<RespuestaHistorial>(
              `${this.api}/asistenta/retiros-sanciones/historial`,
              {
                headers:
                  this.obtenerHeaders(),
                params:
                  this.construirParametros(
                    false
                  )
              }
            )
          })
        ),
        takeUntil(
          this.destroy$
        ),
        finalize(() => {
          this.sincronizandoCasos =
            false;

          this.actualizarVista();
        })
      )
      .subscribe({
        next: (respuesta) => {
          this.resumenCasos =
            respuesta.casos.resumen;

          this.resumenHistorial =
            respuesta.historial.resumen;

          this.catalogos =
            this.pestanaActiva === 'casos'
              ? respuesta.casos.filtrosDisponibles
              : respuesta.historial.filtrosDisponibles;

          if (this.pestanaActiva === 'casos') {
            this.casos =
              Array.isArray(
                respuesta.casos.casos
              )
                ? respuesta.casos.casos
                : [];

            this.paginacion =
              respuesta.casos.paginacion;
          } else {
            this.sanciones =
              Array.isArray(
                respuesta.historial.sanciones
              )
                ? respuesta.historial.sanciones
                : [];

            this.paginacion =
              respuesta.historial.paginacion;
          }

          this.pagina =
            this.paginacion.pagina;

          this.limite =
            this.paginacion.limite;

          this.errorCarga =
            false;

          this.actualizarVista();
        },

        error: (
          error: HttpErrorResponse
        ) => {
          this.procesarError(
            error,
            'No se pudieron actualizar los casos',
            true
          );
        }
      });
  }

  /* =======================================================
     FILTROS
  ======================================================= */

  cambiarServicioFiltro(
    valor: string
  ): void {
    this.servicioFiltro =
      valor || 'todos';

    this.aplicarCambioFiltro();
  }

  cambiarCausalFiltro(
    valor: string
  ): void {
    this.causalFiltro =
      valor || 'todos';

    this.aplicarCambioFiltro();
  }

  cambiarEstadoFiltro(
    valor: string
  ): void {
    this.estadoFiltro =
      valor || 'todos';

    this.aplicarCambioFiltro();
  }

  cambiarOrigenFiltro(
    valor: string
  ): void {
    this.origenFiltro =
      valor || 'todos';

    this.aplicarCambioFiltro();
  }

  cambiarPeriodoFiltro(
    valor: string
  ): void {
    this.periodoFiltro =
      valor || 'todos';

    this.aplicarCambioFiltro();
  }

  cambiarEscuelaFiltro(
    valor:
      number | 'todos'
  ): void {
    this.escuelaFiltro =
      valor;

    this.aplicarCambioFiltro();
  }

  private aplicarCambioFiltro():
    void {
    this.pagina = 1;
    this.cargarDatos();
  }

  limpiarFiltros(): void {
    this.buscar = '';
    this.servicioFiltro =
      'todos';
    this.causalFiltro =
      'todos';
    this.estadoFiltro =
      this.pestanaActiva ===
      'casos'
        ? 'pendiente'
        : 'todos';
    this.origenFiltro =
      'todos';
    this.periodoFiltro =
      'todos';
    this.escuelaFiltro =
      'todos';
    this.pagina = 1;

    this.buscarSubject.next('');
    this.cargarDatos();
  }

  get hayFiltrosActivos():
    boolean {
    return Boolean(
      this.buscar.trim() ||
      this.servicioFiltro !==
        'todos' ||
      this.causalFiltro !==
        'todos' ||
      this.origenFiltro !==
        'todos' ||
      this.periodoFiltro !==
        'todos' ||
      this.escuelaFiltro !==
        'todos' ||
      (
        this.pestanaActiva ===
          'casos' &&
        this.estadoFiltro !==
          'pendiente'
      )
    );
  }

  /* =======================================================
     PAGINACIÓN
  ======================================================= */

  cambiarLimite(
    valor: number
  ): void {
    this.limite =
      Number(valor);

    this.pagina = 1;
    this.cargarDatos();
  }

  irPagina(
    pagina:
      number | undefined
  ): void {
    if (
      !pagina ||
      pagina < 1 ||
      pagina >
        this.paginacion
          .totalPaginas ||
      pagina ===
        this.pagina
    ) {
      return;
    }

    this.pagina =
      pagina;

    this.cargarDatos();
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
      this.paginacion
        .totalPaginas;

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
        tipo: 'separador'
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
      let numero = inicio;
      numero <= fin;
      numero++
    ) {
      items.push({
        tipo: 'pagina',
        valor: numero
      });
    }

    if (
      actual <
      total - 3
    ) {
      items.push({
        tipo: 'separador'
      });
    }

    items.push({
      tipo: 'pagina',
      valor: total
    });

    return items;
  }

  /* =======================================================
     DETALLE DE CASOS Y SANCIONES
  ======================================================= */

  abrirCaso(
    caso:
      CasoRetiroListado
  ): void {
    this.prepararModal(
      'caso'
    );

    this.cargarDetalleCaso(
      caso.idCaso
    );
  }

  abrirSancion(
    sancion:
      SancionHistorial
  ): void {
    this.prepararModal(
      'sancion'
    );

    this.detalleSancion =
      sancion;

    this.cargarDetalleSancion(
      sancion.idSancion
    );
  }

  private prepararModal(
    modo:
      ModoModal
  ): void {
    this.numeroPeticionDetalle +=
      1;

    this.detalleSubscription
      ?.unsubscribe();

    this.modoModal =
      modo;

    this.modalAbierto =
      true;

    this.cargandoDetalle =
      true;

    this.detalleCaso =
      null;

    if (modo === 'caso') {
      this.detalleSancion =
        null;
    }

    this.observacionRevision =
      '';

    this.observacionOriginalModal =
      '';

    document.body.style.overflow =
      'hidden';

    this.actualizarVista();
  }

  private cargarDetalleCaso(
    idCaso: number
  ): void {
    const idPeticion =
      ++this.numeroPeticionDetalle;

    this.detalleSubscription =
      this.http
        .get<RespuestaDetalleCaso>(
          `${this.api}/asistenta/retiros-sanciones/casos/${idCaso}`,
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
            if (
              idPeticion ===
              this.numeroPeticionDetalle
            ) {
              this.cargandoDetalle =
                false;
              this.actualizarVista();
            }
          })
        )
        .subscribe({
          next: (respuesta) => {
            if (
              idPeticion !==
              this.numeroPeticionDetalle
            ) {
              return;
            }

            this.detalleCaso =
              respuesta.caso;

            this.observacionRevision =
              respuesta.caso
                .contador
                .observacionRevision ||
              '';

            this.observacionOriginalModal =
              this.observacionRevision;

            this.actualizarVista();
          },

          error: (
            error:
              HttpErrorResponse
          ) => {
            this.procesarError(
              error,
              'No se pudo cargar el caso'
            );

            void this.cerrarModal(
              true
            );
          }
        });
  }

  private cargarDetalleSancion(
    idSancion: number
  ): void {
    const idPeticion =
      ++this.numeroPeticionDetalle;

    this.detalleSubscription =
      this.http
        .get<RespuestaDetalleSancion>(
          `${this.api}/asistenta/retiros-sanciones/historial/${idSancion}`,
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
            if (
              idPeticion ===
              this.numeroPeticionDetalle
            ) {
              this.cargandoDetalle =
                false;
              this.actualizarVista();
            }
          })
        )
        .subscribe({
          next: (respuesta) => {
            if (
              idPeticion !==
              this.numeroPeticionDetalle
            ) {
              return;
            }

            this.detalleSancion =
              respuesta.sancion;

            this.detalleCaso =
              respuesta.caso;

            this.observacionRevision =
              respuesta.sancion
                .motivoDetallado ||
              '';

            this.observacionOriginalModal =
              this.observacionRevision;

            this.actualizarVista();
          },

          error: (
            error:
              HttpErrorResponse
          ) => {
            this.procesarError(
              error,
              'No se pudo cargar la sanción'
            );

            void this.cerrarModal(
              true
            );
          }
        });
  }

  async cerrarModal(
    forzar = false
  ): Promise<void> {
    if (
      this.procesandoDecision
    ) {
      return;
    }

    const observacionCambio =
      this.modoModal === 'caso' &&
      this.detalleCaso?.puedeResolver &&
      this.observacionRevision.trim() !==
        this.observacionOriginalModal.trim();

    if (
      observacionCambio &&
      !forzar
    ) {
      const confirmacion =
        await Swal.fire({
          icon: 'warning',
          title:
            '¿Cerrar la revisión?',
          text:
            'La observación escrita todavía no forma parte de una decisión y se perderá al cerrar.',
          showCancelButton:
            true,
          confirmButtonText:
            'Sí, cerrar',
          cancelButtonText:
            'Seguir revisando',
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
    }

    this.numeroPeticionDetalle +=
      1;

    this.detalleSubscription
      ?.unsubscribe();

    this.modalAbierto =
      false;

    this.cargandoDetalle =
      false;

    this.detalleCaso =
      null;

    this.detalleSancion =
      null;

    this.observacionRevision =
      '';

    this.observacionOriginalModal =
      '';

    document.body.style.overflow =
      '';

    this.actualizarVista();
  }

  /* =======================================================
     DECISIONES
  ======================================================= */

  async retirarServicio():
    Promise<void> {
    if (
      !this.detalleCaso ||
      !this.detalleCaso
        .puedeResolver ||
      this.procesandoDecision
    ) {
      return;
    }

    const observacion =
      this.observacionRevision
        .trim();

    if (
      !this.validarObservacion(
        observacion
      )
    ) {
      return;
    }

    const servicio =
      this.detalleCaso
        .contador
        .servicioEtiqueta
        .toLowerCase();

    const confirmacion =
      await Swal.fire({
        icon: 'warning',
        title:
          `Retirar ${servicio}`,
        html: `
          <div class="withdrawal-confirmation">
            <p>
              Se deshabilitará únicamente el servicio de
              <strong>${servicio}</strong> para
              <strong>${this.nombreBecarioDetalle}</strong>.
            </p>
            <p>
              El otro servicio permanecerá habilitado cuando corresponda.
              Esta decisión quedará registrada en el historial.
            </p>
          </div>
        `,
        showCancelButton:
          true,
        confirmButtonText:
          'Retirar servicio',
        cancelButtonText:
          'Cancelar',
        confirmButtonColor:
          '#b42318',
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

    this.procesarDecision(
      'retirar-servicio',
      observacion
    );
  }

  async descartarCaso():
    Promise<void> {
    if (
      !this.detalleCaso ||
      !this.detalleCaso
        .puedeResolver ||
      this.procesandoDecision
    ) {
      return;
    }

    const observacion =
      this.observacionRevision
        .trim();

    if (
      !this.validarObservacion(
        observacion
      )
    ) {
      return;
    }

    const confirmacion =
      await Swal.fire({
        icon: 'question',
        title:
          'Descartar caso',
        text:
          'El caso se marcará como descartado y no se modificará ningún servicio del becario.',
        showCancelButton:
          true,
        confirmButtonText:
          'Descartar caso',
        cancelButtonText:
          'Cancelar',
        confirmButtonColor:
          '#475467',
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

    this.procesarDecision(
      'descartar',
      observacion
    );
  }

  private validarObservacion(
    observacion: string
  ): boolean {
    if (
      observacion.length <
      this.minimoObservacion
    ) {
      Swal.fire({
        icon: 'warning',
        title:
          'Observación requerida',
        text:
          `Escriba una observación de al menos ${this.minimoObservacion} caracteres para sustentar la decisión.`,
        confirmButtonText:
          'Entendido',
        confirmButtonColor:
          '#2563eb',
        background:
          '#ffffff',
        color:
          '#1e293b'
      });

      return false;
    }

    return true;
  }

  private procesarDecision(
    accion:
      AccionCaso,
    observacion: string
  ): void {
    if (!this.detalleCaso) {
      return;
    }

    const idCaso =
      this.detalleCaso
        .contador
        .id;

    this.decisionSubscription
      ?.unsubscribe();

    this.procesandoDecision =
      true;

    this.actualizarVista();

    Swal.fire({
      title:
        accion ===
        'retirar-servicio'
          ? 'Aplicando retiro'
          : 'Descartando caso',
      text:
        'Espere un momento mientras se registra la decisión.',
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

    this.decisionSubscription =
      this.http
        .post<RespuestaDecisionCaso>(
          `${this.api}/asistenta/retiros-sanciones/casos/${idCaso}/${accion}`,
          {
            observacionRevision:
              observacion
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
            this.procesandoDecision =
              false;
            this.actualizarVista();
          })
        )
        .subscribe({
          next: (respuesta) => {
            Swal.close();

            this.detalleCaso =
              respuesta.caso;

            this.observacionRevision =
              respuesta.caso
                .contador
                .observacionRevision ||
              observacion;

            this.observacionOriginalModal =
              this.observacionRevision;

            this.cargarDatos(true);

            Swal.fire({
              icon: 'success',
              iconColor:
                '#2563eb',
              title:
                accion ===
                'retirar-servicio'
                  ? 'Servicio retirado'
                  : 'Caso descartado',
              text:
                respuesta.mensaje,
              confirmButtonText:
                'Aceptar',
              confirmButtonColor:
                '#2563eb',
              background:
                '#ffffff',
              color:
                '#1e293b'
            });

            this.actualizarVista();
          },

          error: (
            error:
              HttpErrorResponse
          ) => {
            Swal.close();

            this.procesarError(
              error,
              accion ===
              'retirar-servicio'
                ? 'No se pudo retirar el servicio'
                : 'No se pudo descartar el caso'
            );

            if (
              error.status === 409
            ) {
              this.cargarDetalleCaso(
                idCaso
              );
            }
          }
        });
  }

  /* =======================================================
     GETTERS DEL MODAL
  ======================================================= */

  get nombreBecarioDetalle():
    string {
    return (
      this.detalleCaso
        ?.becario
        .estudiante
        .nombreCompleto ||
      this.detalleSancion
        ?.becario
        .nombreCompleto ||
      'el becario'
    );
  }

  get inicialesBecarioDetalle():
    string {
    return (
      this.detalleCaso
        ?.becario
        .estudiante
        .iniciales ||
      this.detalleSancion
        ?.becario
        .iniciales ||
      'BE'
    );
  }

  get codigoBecarioDetalle():
    string {
    return (
      this.detalleCaso
        ?.becario
        .codigoBecario ||
      this.detalleSancion
        ?.becario
        .codigoBecario ||
      ''
    );
  }

  get codigoUniversitarioDetalle():
    string {
    return (
      this.detalleCaso
        ?.becario
        .estudiante
        .codigoUniversitario ||
      this.detalleSancion
        ?.becario
        .codigoUniversitario ||
      ''
    );
  }

  get escuelaDetalle():
    string {
    return (
      this.detalleCaso
        ?.becario
        .escuela
        .nombre ||
      this.detalleSancion
        ?.becario
        .escuela
        .nombre ||
      'Sin escuela registrada'
    );
  }

  get servicioDetalle():
    string {
    return (
      this.detalleCaso
        ?.contador
        .servicioEtiqueta ||
      this.detalleSancion
        ?.servicioEtiqueta ||
      'No especificado'
    );
  }

  get periodoDetalle():
    string {
    if (this.detalleCaso) {
      return (
        `${this.detalleCaso.periodo.mesEtiqueta} ` +
        `${this.detalleCaso.periodo.anio}`
      );
    }

    return (
      this.detalleSancion
        ?.periodo
        ?.etiqueta ||
      'No especificado'
    );
  }

  get observacionRestante():
    number {
    return Math.max(
      0,
      this.maximoObservacion -
      this.observacionRevision.length
    );
  }

  /* =======================================================
     UTILIDADES VISUALES
  ======================================================= */

  formatearFecha(
    valor:
      string | null | undefined
  ): string {
    if (!valor) {
      return '—';
    }

    const fechaSolo =
      String(valor).slice(
        0,
        10
      );

    const coincidencia =
      /^(\d{4})-(\d{2})-(\d{2})$/
        .exec(fechaSolo);

    if (coincidencia) {
      const fecha =
        new Date(
          Number(coincidencia[1]),
          Number(coincidencia[2]) - 1,
          Number(coincidencia[3])
        );

      return new Intl.DateTimeFormat(
        'es-PE',
        {
          day: '2-digit',
          month: 'short',
          year: 'numeric'
        }
      ).format(fecha);
    }

    const fecha =
      new Date(valor);

    return Number.isNaN(
      fecha.getTime()
    )
      ? '—'
      : new Intl.DateTimeFormat(
          'es-PE',
          {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
          }
        ).format(fecha);
  }

  formatearFechaHora(
    valor:
      string | null | undefined
  ): string {
    if (!valor) {
      return '—';
    }

    const fecha =
      new Date(valor);

    if (
      Number.isNaN(
        fecha.getTime()
      )
    ) {
      return '—';
    }

    return new Intl.DateTimeFormat(
      'es-PE',
      {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      }
    ).format(fecha);
  }

  servicioClase(
    servicio:
      string | null
  ): string {
    return servicio ===
      'desayuno'
        ? 'service-breakfast'
        : servicio ===
          'almuerzo'
          ? 'service-lunch'
          : 'service-neutral';
  }

  estadoCasoClase(
    estado:
      string | null
  ): string {
    switch (estado) {
      case 'pendiente':
        return 'status-pending';

      case 'atendido':
        return 'status-attended';

      case 'descartado':
        return 'status-dismissed';

      default:
        return 'status-neutral';
    }
  }

  origenClase(
    origen:
      string | null
  ): string {
    return origen ===
      'historico_importado'
        ? 'origin-history'
        : 'origin-system';
  }

  asistenciaClase(
    estado:
      string | null
  ): string {
    switch (estado) {
      case 'presente':
        return 'attendance-present';

      case 'falta_justificada':
        return 'attendance-justified';

      case 'falta_injustificada':
        return 'attendance-absent';

      default:
        return 'attendance-neutral';
    }
  }

  asistenciaEtiqueta(
    estado:
      string | null
  ): string {
    switch (estado) {
      case 'presente':
        return 'Presente';

      case 'falta_justificada':
        return 'Justificada';

      case 'falta_injustificada':
        return 'Injustificada';

      default:
        return estado || 'Sin estado';
    }
  }

  causalResumen(
    causal:
      CausalRetiro | null
  ): string {
    switch (causal) {
      case 'faltas_consecutivas':
        return '3 consecutivas';

      case 'faltas_acumuladas_mes':
        return '5 acumuladas';

      case 'ambas':
        return 'Ambas causales';

      default:
        return 'Sin causal';
    }
  }

  beneficioEtiqueta(
    desayuno: boolean,
    almuerzo: boolean
  ): string {
    if (
      desayuno &&
      almuerzo
    ) {
      return 'Desayuno y almuerzo';
    }

    if (desayuno) {
      return 'Solo desayuno';
    }

    if (almuerzo) {
      return 'Solo almuerzo';
    }

    return 'Sin servicios';
  }

  trackPorCaso(
    _: number,
    caso:
      CasoRetiroListado
  ): number {
    return caso.idCaso;
  }

  trackPorSancion(
    _: number,
    sancion:
      SancionHistorial
  ): number {
    return sancion.idSancion;
  }
}
