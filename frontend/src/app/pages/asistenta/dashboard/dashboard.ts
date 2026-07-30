import { CommonModule } from '@angular/common';

import {
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit
} from '@angular/core';

import {
  HttpClient,
  HttpErrorResponse,
  HttpHeaders,
  HttpParams
} from '@angular/common/http';

import {
  Router,
  RouterLink
} from '@angular/router';

import {
  Subject,
  Subscription,
  catchError,
  finalize,
  forkJoin,
  interval,
  of,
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
   TIPOS E INTERFACES
========================================================= */

type ServicioComedor =
  | 'desayuno'
  | 'almuerzo';

type EstadoJornada =
  | 'nueva'
  | 'incompleta'
  | 'completa';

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

interface JornadaAsistencia {
  fecha: string;
  servicio: ServicioComedor;
  estado: EstadoJornada;
  registrada: boolean;
  completa: boolean;
  puedeEditar?: boolean;
  fechaActual?: string;
}

interface RespuestaAsistencia {
  ok: boolean;
  jornada: JornadaAsistencia;
  resumen: ResumenAsistencia;
}

interface ResumenJustificaciones {
  total: number;
  pendientes: number;
  aprobadas: number;
  rechazadas: number;
  vencidas: number;
  noProcedentes?: number;
}

interface RespuestaJustificaciones {
  ok: boolean;
  resumen: ResumenJustificaciones;
}

interface ResumenRetiros {
  casosDetectados: number;
  pendientesRevision: number;
  bloqueadosJustificacion: number;
  atendidos: number;
  descartados: number;
  suspendidosTemporales: number;
  retirados: number;
  retirosParciales: number;
}

interface RespuestaRetiros {
  ok: boolean;
  resumen: ResumenRetiros;
}

interface EstadoServicioDashboard {
  servicio: ServicioComedor;
  etiqueta: string;
  icono: string;
  jornada: JornadaAsistencia;
  resumen: ResumenAsistencia;
}

/* =========================================================
   COMPONENTE
========================================================= */

@Component({
  selector: 'app-dashboard-asistenta',

  standalone: true,

  imports: [
    CommonModule,
    RouterLink
  ],

  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss'
})
export class Dashboard
  implements OnInit, OnDestroy {

  private readonly api =
    environment.apiUrl.replace(
      /\/$/,
      ''
    );

  private readonly destroy$ =
    new Subject<void>();

  private cargaSubscription?:
    Subscription;

  private componenteDestruido =
    false;

  private sesionExpiradaProcesada =
    false;

  /* =======================================================
     ESTADO GENERAL
  ======================================================= */

  fechaHoy = '';
  fechaHoyEtiqueta = '';

  cargandoInicial = true;
  actualizando = false;
  errorCarga = false;
  datosParciales = false;

  mensajeErrorCarga =
    'No fue posible cargar el resumen operativo.';

  ultimaActualizacion:
    Date | null =
    null;

  /* =======================================================
     RESÚMENES
  ======================================================= */

  desayuno:
    EstadoServicioDashboard =
    this.crearEstadoServicio(
      'desayuno'
    );

  almuerzo:
    EstadoServicioDashboard =
    this.crearEstadoServicio(
      'almuerzo'
    );

  resumenJustificaciones:
    ResumenJustificaciones = {
      total: 0,
      pendientes: 0,
      aprobadas: 0,
      rechazadas: 0,
      vencidas: 0,
      noProcedentes: 0
    };

  resumenRetiros:
    ResumenRetiros = {
      casosDetectados: 0,
      pendientesRevision: 0,
      bloqueadosJustificacion: 0,
      atendidos: 0,
      descartados: 0,
      suspendidosTemporales: 0,
      retirados: 0,
      retirosParciales: 0
    };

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

    this.fechaHoyEtiqueta =
      this.formatearFechaLarga(
        this.fechaHoy
      );

    this.cargarDashboard();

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
          !this.cargandoInicial &&
          !this.actualizando;

        if (puedeActualizar) {
          this.cargarDashboard(
            true
          );
        }
      });
  }

  ngOnDestroy(): void {
    this.componenteDestruido =
      true;

    this.cargaSubscription
      ?.unsubscribe();

    this.destroy$.next();
    this.destroy$.complete();
  }

  /* =======================================================
     VISTA Y AUTENTICACIÓN
  ======================================================= */

  private actualizarVista(): void {
    if (
      this.componenteDestruido
    ) {
      return;
    }

    this.cdr.markForCheck();
  }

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
    if (
      this.sesionExpiradaProcesada
    ) {
      return;
    }

    this.sesionExpiradaProcesada =
      true;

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
        '#172033'
    }).then(() => {
      this.router.navigate([
        '/login'
      ]);
    });
  }

  /* =======================================================
     CARGA DEL DASHBOARD
  ======================================================= */

  cargarDashboard(
    silencioso = false
  ): void {
    if (
      this.actualizando &&
      silencioso
    ) {
      return;
    }

    this.cargaSubscription
      ?.unsubscribe();

    if (silencioso) {
      this.actualizando = true;
    } else {
      this.cargandoInicial = true;
      this.errorCarga = false;
    }

    this.datosParciales = false;
    this.actualizarVista();

    const headers =
      this.obtenerHeaders();

    const errores =
      new Set<string>();

    const capturarError =
      <T>(modulo: string) =>
      (
        error:
          HttpErrorResponse
      ) => {
        console.error(
          `Error cargando ${modulo}:`,
          error
        );

        errores.add(modulo);

        if (
          error.status === 401
        ) {
          this.manejarSesionExpirada();
        }

        return of(
          null as T | null
        );
      };

    const asistenciaParams =
      (
        servicio:
          ServicioComedor
      ) =>
        new HttpParams()
          .set(
            'fecha',
            this.fechaHoy
          )
          .set(
            'servicio',
            servicio
          );

    const justificacionesParams =
      new HttpParams()
        .set('buscar', '')
        .set('estado', 'pendiente')
        .set('tipo', 'todos')
        .set('periodo', 'todos')
        .set('escuela', 'todos')
        .set('pagina', '1')
        .set('limite', '5')
        .set(
          'orden',
          'fecha_subida'
        )
        .set(
          'direccion',
          'desc'
        );

    const retirosParams =
      new HttpParams()
        .set('buscar', '')
        .set('servicio', 'todos')
        .set('causal', 'todos')
        .set('estado', 'pendiente')
        .set('origen', 'todos')
        .set('periodo', 'todos')
        .set('escuela', 'todos')
        .set('pagina', '1')
        .set('limite', '5')
        .set(
          'orden',
          'fecha_deteccion'
        )
        .set(
          'direccion',
          'desc'
        );

    this.cargaSubscription =
      forkJoin({
        desayuno:
          this.http
            .get<RespuestaAsistencia>(
              `${this.api}/asistenta/asistencia`,
              {
                headers,
                params:
                  asistenciaParams(
                    'desayuno'
                  )
              }
            )
            .pipe(
              catchError(
                capturarError<RespuestaAsistencia>(
                  'asistencia de desayuno'
                )
              )
            ),

        almuerzo:
          this.http
            .get<RespuestaAsistencia>(
              `${this.api}/asistenta/asistencia`,
              {
                headers,
                params:
                  asistenciaParams(
                    'almuerzo'
                  )
              }
            )
            .pipe(
              catchError(
                capturarError<RespuestaAsistencia>(
                  'asistencia de almuerzo'
                )
              )
            ),

        justificaciones:
          this.http
            .get<RespuestaJustificaciones>(
              `${this.api}/asistenta/justificaciones`,
              {
                headers,
                params:
                  justificacionesParams
              }
            )
            .pipe(
              catchError(
                capturarError<RespuestaJustificaciones>(
                  'justificaciones'
                )
              )
            ),

        retiros:
          this.http
            .get<RespuestaRetiros>(
              `${this.api}/asistenta/retiros-sanciones/casos`,
              {
                headers,
                params:
                  retirosParams
              }
            )
            .pipe(
              catchError(
                capturarError<RespuestaRetiros>(
                  'retiros y sanciones'
                )
              )
            )
      })
        .pipe(
          takeUntil(
            this.destroy$
          ),
          finalize(() => {
            this.cargandoInicial =
              false;

            this.actualizando =
              false;

            this.actualizarVista();
          })
        )
        .subscribe({
          next: (respuesta) => {
            const resultados = [
              respuesta.desayuno,
              respuesta.almuerzo,
              respuesta.justificaciones,
              respuesta.retiros
            ];

            const exitos =
              resultados.filter(
                Boolean
              ).length;

            this.errorCarga =
              exitos === 0;

            this.datosParciales =
              exitos > 0 &&
              errores.size > 0;

            if (
              respuesta.desayuno
            ) {
              this.desayuno = {
                ...this.desayuno,
                jornada:
                  respuesta
                    .desayuno
                    .jornada,
                resumen:
                  respuesta
                    .desayuno
                    .resumen
              };
            }

            if (
              respuesta.almuerzo
            ) {
              this.almuerzo = {
                ...this.almuerzo,
                jornada:
                  respuesta
                    .almuerzo
                    .jornada,
                resumen:
                  respuesta
                    .almuerzo
                    .resumen
              };
            }

            if (
              respuesta.justificaciones
            ) {
              this.resumenJustificaciones =
                respuesta
                  .justificaciones
                  .resumen;
            }

            if (
              respuesta.retiros
            ) {
              this.resumenRetiros =
                respuesta
                  .retiros
                  .resumen;
            }

            if (
              exitos > 0
            ) {
              this.ultimaActualizacion =
                new Date();
            }

            this.actualizarVista();
          },

          error: (
            error:
              HttpErrorResponse
          ) => {
            console.error(
              'Error general cargando el dashboard:',
              error
            );

            this.errorCarga = true;

            this.mensajeErrorCarga =
              error.error?.mensaje ||
              'No fue posible cargar el resumen operativo.';

            this.actualizarVista();
          }
        });
  }

  actualizarDashboard(): void {
    if (
      this.cargandoInicial ||
      this.actualizando
    ) {
      return;
    }

    this.cargarDashboard(
      true
    );
  }

  reintentarCarga(): void {
    this.cargarDashboard();
  }

  /* =======================================================
     GETTERS DE RESUMEN
  ======================================================= */

  get justificacionesPendientes():
    number {
    return Number(
      this.resumenJustificaciones
        .pendientes ||
      0
    );
  }

  get casosPendientes():
    number {
    return Number(
      this.resumenRetiros
        .pendientesRevision ||
      0
    );
  }

  get jornadasIncompletas():
    number {
    return [
      this.desayuno,
      this.almuerzo
    ].filter(
      (servicio) =>
        servicio.resumen
          .totalProgramados > 0 &&
        servicio.jornada
          .estado !== 'completa'
    ).length;
  }

  get pendientesTotales():
    number {
    return (
      this.justificacionesPendientes +
      this.casosPendientes +
      this.jornadasIncompletas
    );
  }

  get ultimaActualizacionEtiqueta():
    string {
    if (
      !this.ultimaActualizacion
    ) {
      return 'Sin actualizar';
    }

    return (
      'Actualizado a las ' +
      this.formatearHora(
        this.ultimaActualizacion
      )
    );
  }

  /* =======================================================
     ESTADO VISUAL DE JORNADAS
  ======================================================= */

  obtenerEstadoEtiqueta(
    servicio:
      EstadoServicioDashboard
  ): string {
    if (
      servicio.resumen
        .totalProgramados === 0
    ) {
      return 'Sin programación';
    }

    if (
      servicio.jornada
        .estado === 'completa'
    ) {
      return 'Registro completo';
    }

    if (
      servicio.jornada
        .estado === 'incompleta'
    ) {
      return 'Registro incompleto';
    }

    return 'Sin registrar';
  }

  obtenerClaseEstado(
    servicio:
      EstadoServicioDashboard
  ): string {
    if (
      servicio.resumen
        .totalProgramados === 0
    ) {
      return 'neutral';
    }

    if (
      servicio.jornada
        .estado === 'completa'
    ) {
      return 'complete';
    }

    if (
      servicio.jornada
        .estado === 'incompleta'
    ) {
      return 'incomplete';
    }

    return 'new';
  }

  obtenerTextoPrioridad(
    cantidad: number,
    singular: string,
    plural: string
  ): string {
    if (
      cantidad === 0
    ) {
      return 'No hay pendientes';
    }

    return (
      `${cantidad} ` +
      (
        cantidad === 1
          ? singular
          : plural
      )
    );
  }

  /* =======================================================
     FORMATOS Y VALORES INICIALES
  ======================================================= */

  private crearEstadoServicio(
    servicio:
      ServicioComedor
  ):
    EstadoServicioDashboard {
    return {
      servicio,
      etiqueta:
        servicio === 'desayuno'
          ? 'Desayuno'
          : 'Almuerzo',
      icono:
        servicio === 'desayuno'
          ? 'fa-solid fa-mug-hot'
          : 'fa-solid fa-utensils',
      jornada: {
        fecha: '',
        servicio,
        estado: 'nueva',
        registrada: false,
        completa: false
      },
      resumen: {
        totalProgramados: 0,
        presentes: 0,
        ausentes: 0,
        justificados: 0,
        sinMarcar: 0,
        marcados: 0,
        porcentajeAsistencia: 0,
        porcentajeRegistro: 0
      }
    };
  }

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

  formatearFechaLarga(
    valor: string
  ): string {
    const [
      anio,
      mes,
      dia
    ] = valor
      .slice(0, 10)
      .split('-')
      .map(Number);

    if (
      !anio ||
      !mes ||
      !dia
    ) {
      return valor;
    }

    const texto =
      new Intl.DateTimeFormat(
        'es-PE',
        {
          weekday:
            'long',
          day:
            '2-digit',
          month:
            'long',
          year:
            'numeric'
        }
      ).format(
        new Date(
          anio,
          mes - 1,
          dia
        )
      );

    return (
      texto.charAt(0)
        .toUpperCase() +
      texto.slice(1)
    );
  }

  private formatearHora(
    fecha: Date
  ): string {
    return new Intl.DateTimeFormat(
      'es-PE',
      {
        timeZone:
          'America/Lima',
        hour:
          '2-digit',
        minute:
          '2-digit',
        hour12:
          true
      }
    ).format(fecha);
  }

  trackByServicio(
    _:
      number,
    servicio:
      EstadoServicioDashboard
  ): string {
    return servicio.servicio;
  }
}
