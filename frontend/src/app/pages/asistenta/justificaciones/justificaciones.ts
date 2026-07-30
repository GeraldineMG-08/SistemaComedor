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
  DomSanitizer,
  SafeResourceUrl
} from '@angular/platform-browser';

import {
  Router
} from '@angular/router';

import {
  Subject,
  Subscription,
  debounceTime,
  distinctUntilChanged,
  finalize,
  interval,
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

type EstadoJustificacion =
  | 'pendiente'
  | 'aprobada'
  | 'rechazada'
  | 'vencida';

type TipoDocumento =
  | 'fut'
  | 'sustento';

type EstadoDocumento =
  | 'disponible'
  | 'inactivo'
  | 'historico_no_disponible'
  | 'no_presentado';

/* =========================================================
   INTERFACES
========================================================= */

interface OpcionCatalogo {
  valor: string;
  etiqueta: string;
}

interface EscuelaCatalogo {
  id: number;
  nombre: string;
  cantidadJustificaciones: number;
}

interface CatalogosJustificaciones {
  estados: OpcionCatalogo[];
  tipos: OpcionCatalogo[];
  periodos: OpcionCatalogo[];
  escuelas: EscuelaCatalogo[];
  limites: number[];
}

interface ResumenJustificaciones {
  total: number;
  pendientes: number;
  aprobadas: number;
  rechazadas: number;
  vencidas: number;
  noProcedentes: number;
}

interface PaginacionJustificaciones {
  pagina: number;
  limite: number;
  totalRegistros: number;
  totalPaginas: number;
  desde: number;
  hasta: number;
  tieneAnterior: boolean;
  tieneSiguiente: boolean;
}

interface DocumentoJustificacion {
  idArchivo: number | null;
  disponible: boolean;
  estado: EstadoDocumento;

  nombreOriginal: string | null;
  mimeType: string | null;
  tamanoBytes: number | null;
  fechaSubida: string | null;

  activo: boolean | null;
  referenciaHistorica: boolean;
}

interface BecarioJustificacion {
  idBecario: number;
  idUsuario: number;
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
  estadoBecario: string | null;

  escuela: {
    id: number;
    nombre: string;
  };

  facultad: {
    id: number | null;
    nombre: string;
  };
}

interface InasistenciaJustificacion {
  fecha: string | null;
  servicio: string;
  estado: string;
  observacion: string | null;
}

interface SolicitudJustificacion {
  motivo: string;
  tipo: string;
  tipoEtiqueta: string;

  fechaSubida: string;

  plazoCumplido: boolean;
  plazoEtiqueta: string;

  estado: EstadoJustificacion;
  estadoEtiqueta: string;
}

interface RevisionJustificacion {
  revisada: boolean;
  soloLectura: boolean;

  fechaRevision: string | null;

  revisadoPor: number | null;
  codigoRevisor: string | null;
  nombreRevisor: string | null;

  observaciones: string | null;
}

interface PermisosJustificacion {
  puedeRevisar: boolean;
  puedeAprobar: boolean;
  puedeRechazar: boolean;
  requiereFutParaAprobar: boolean;
}

interface Justificacion {
  idJustificacion: number;
  idRegistroAsistencia: number;

  becario: BecarioJustificacion;
  inasistencia: InasistenciaJustificacion;
  solicitud: SolicitudJustificacion;

  documentos: {
    fut: DocumentoJustificacion;
    sustento: DocumentoJustificacion;
    cantidadDisponibles: number;
  };

  revision: RevisionJustificacion;
  permisos: PermisosJustificacion;

  auditoria?: {
    solicitudCreadaEn: string;
    solicitudResueltaEn: string | null;
  };
}

interface RespuestaListado {
  ok: boolean;

  resumen: ResumenJustificaciones;

  filtrosDisponibles:
    CatalogosJustificaciones;

  filtrosAplicados: {
    buscar: string;
    estado: string;
    tipo: string;
    escuela: string;
    periodo: string;
    orden: string;
    direccion: string;
  };

  paginacion:
    PaginacionJustificaciones;

  justificaciones:
    Justificacion[];
}

interface RespuestaDetalle {
  ok: boolean;
  justificacion: Justificacion;
}

interface RespuestaResolucion {
  ok: boolean;
  mensaje: string;
  operacion:
    | 'aprobada'
    | 'rechazada';

  justificacion:
    Justificacion;

  contadorFaltas:
    unknown;

  notificacion:
    unknown;
}

interface ItemPaginacion {
  tipo:
    | 'pagina'
    | 'separador';

  valor?: number;
}

/* =========================================================
   COMPONENTE
========================================================= */

@Component({
  selector: 'app-justificaciones',

  standalone: true,

  imports: [
    CommonModule,
    FormsModule
  ],

  templateUrl:
    './justificaciones.html',

  styleUrl:
    './justificaciones.scss'
})
export class Justificaciones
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

  private documentoSubscription?:
    Subscription;

  private resolucionSubscription?:
    Subscription;

  private numeroPeticionListado = 0;
  private numeroPeticionDetalle = 0;
  private numeroPeticionDocumento = 0;

  private componenteDestruido =
    false;

  /* =======================================================
     CARGA GENERAL
  ======================================================= */

  cargandoInicial = true;
  cargandoTabla = false;

  sincronizandoSilenciosamente =
    false;

  errorCarga = false;

  mensajeErrorCarga =
    'No fue posible cargar las justificaciones.';

  /* =======================================================
     INFORMACIÓN
  ======================================================= */

  resumen:
    ResumenJustificaciones = {
      total: 0,
      pendientes: 0,
      aprobadas: 0,
      rechazadas: 0,
      vencidas: 0,
      noProcedentes: 0
    };

  catalogos:
    CatalogosJustificaciones = {
      estados: [
        {
          valor: 'todos',
          etiqueta: 'Todos'
        },
        {
          valor: 'pendiente',
          etiqueta: 'Pendientes'
        },
        {
          valor: 'aprobada',
          etiqueta: 'Aprobadas'
        },
        {
          valor: 'rechazada',
          etiqueta: 'Rechazadas'
        },
        {
          valor: 'vencida',
          etiqueta: 'Vencidas'
        }
      ],

      tipos: [
        {
          valor: 'todos',
          etiqueta: 'Todos los tipos'
        }
      ],

      periodos: [
        {
          valor: 'todos',
          etiqueta: 'Todos los periodos'
        }
      ],

      escuelas: [],

      limites: [
        5,
        10,
        25,
        50
      ]
    };

  justificaciones:
    Justificacion[] = [];

  paginacion:
    PaginacionJustificaciones = {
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

  estadoFiltro = 'todos';
  tipoFiltro = 'todos';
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

  cargandoDetalle = false;

  detalle:
    Justificacion | null =
    null;

  observacionRevision = '';

  private observacionOriginalModal =
    '';

  procesandoDecision = false;

  readonly maximoObservacionRevision =
    500;

  /* =======================================================
     DOCUMENTOS
  ======================================================= */

  documentoActivoTipo:
    TipoDocumento | null =
    null;

  documentoCargando = false;

  documentoError = '';

  documentoBlob:
    Blob | null =
    null;

  documentoUrl:
    string | null =
    null;

  documentoUrlSeguro:
    SafeResourceUrl | null =
    null;

  constructor(
    private readonly http:
      HttpClient,

    private readonly auth:
      AuthService,

    private readonly router:
      Router,

    private readonly sanitizer:
      DomSanitizer,

    private readonly cdr:
      ChangeDetectorRef
  ) {}

  /* =======================================================
     CICLO DE VIDA
  ======================================================= */

  ngOnInit(): void {
    this.configurarBusqueda();

    this.configurarActualizacionAutomatica();

    this.cargarListado();
  }

  ngOnDestroy(): void {
    this.componenteDestruido =
      true;

    this.listadoSubscription
      ?.unsubscribe();

    this.detalleSubscription
      ?.unsubscribe();

    this.documentoSubscription
      ?.unsubscribe();

    this.resolucionSubscription
      ?.unsubscribe();

    this.destroy$.next();
    this.destroy$.complete();

    this.liberarVistaDocumento();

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
     ACTUALIZACIÓN DE VISTA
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
     BUSCADOR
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

        this.cargarListado();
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
     ACTUALIZACIÓN AUTOMÁTICA
  ======================================================= */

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
          this.cargarListado(
            true
          );
        }
      });
  }

  /* =======================================================
     LISTADO
  ======================================================= */

  cargarListado(
    silencioso = false
  ): void {
    const idPeticion =
      ++this.numeroPeticionListado;

    this.listadoSubscription
      ?.unsubscribe();

    if (silencioso) {
      this.sincronizandoSilenciosamente =
        true;
    } else {
      if (
        this.justificaciones.length ===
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

    let params =
      new HttpParams()
        .set(
          'buscar',
          this.buscar.trim()
        )
        .set(
          'estado',
          this.estadoFiltro
        )
        .set(
          'tipo',
          this.tipoFiltro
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
          String(
            this.pagina
          )
        )
        .set(
          'limite',
          String(
            this.limite
          )
        )
        .set(
          'orden',
          'fecha_subida'
        )
        .set(
          'direccion',
          'desc'
        );

    this.listadoSubscription =
      this.http
        .get<RespuestaListado>(
          `${this.api}/asistenta/justificaciones`,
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

            this.resumen =
              respuesta.resumen;

            this.catalogos =
              respuesta
                .filtrosDisponibles;

            this.paginacion =
              respuesta.paginacion;

            this.justificaciones =
              Array.isArray(
                respuesta.justificaciones
              )
                ? respuesta.justificaciones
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
                'No fue posible cargar las justificaciones.';
            }

            this.actualizarVista();

            this.procesarError(
              error,
              'No se pudieron cargar las justificaciones',
              false
            );
          }
        });
  }

  reintentarCarga(): void {
    this.cargarListado();
  }

  actualizarListado(): void {
    if (
      this.cargandoInicial ||
      this.cargandoTabla ||
      this.sincronizandoSilenciosamente
    ) {
      return;
    }

    this.cargarListado();
  }

  /* =======================================================
     FILTROS
  ======================================================= */

  cambiarEstadoFiltro(
    valor: string
  ): void {
    this.estadoFiltro =
      valor || 'todos';

    this.pagina = 1;

    this.cargarListado();
  }

  cambiarTipoFiltro(
    valor: string
  ): void {
    this.tipoFiltro =
      valor || 'todos';

    this.pagina = 1;

    this.cargarListado();
  }

  cambiarPeriodoFiltro(
    valor: string
  ): void {
    this.periodoFiltro =
      valor || 'todos';

    this.pagina = 1;

    this.cargarListado();
  }

  cambiarEscuelaFiltro(
    valor:
      number |
      'todos'
  ): void {
    this.escuelaFiltro =
      valor;

    this.pagina = 1;

    this.cargarListado();
  }

  limpiarFiltros(): void {
    this.buscar = '';

    this.estadoFiltro =
      'todos';

    this.tipoFiltro =
      'todos';

    this.periodoFiltro =
      'todos';

    this.escuelaFiltro =
      'todos';

    this.pagina = 1;

    this.buscarSubject.next(
      ''
    );

    this.cargarListado();
  }

  get hayFiltrosActivos():
    boolean {
    return Boolean(
      this.buscar.trim() ||
      this.estadoFiltro !==
        'todos' ||
      this.tipoFiltro !==
        'todos' ||
      this.periodoFiltro !==
        'todos' ||
      this.escuelaFiltro !==
        'todos'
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

    this.cargarListado();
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
        this.paginacion.totalPaginas ||
      pagina ===
        this.pagina
    ) {
      return;
    }

    this.pagina =
      pagina;

    this.cargarListado();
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
          tipo:
            'pagina',

          valor:
            1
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
     MODAL
  ======================================================= */

  abrirDetalle(
    justificacion:
      Justificacion
  ): void {
    const idPeticion =
      ++this.numeroPeticionDetalle;

    this.detalleSubscription
      ?.unsubscribe();

    this.modalAbierto =
      true;

    this.cargandoDetalle =
      true;

    this.detalle =
      justificacion;

    this.observacionRevision =
      justificacion
        .revision
        .observaciones ||
      '';

    this.observacionOriginalModal =
      this.observacionRevision;

    this.documentoActivoTipo =
      null;

    this.liberarVistaDocumento();

    document.body.style.overflow =
      'hidden';

    this.actualizarVista();

    this.detalleSubscription =
      this.http
        .get<RespuestaDetalle>(
          `${this.api}/asistenta/justificaciones/${justificacion.idJustificacion}`,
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

            this.detalle =
              respuesta.justificacion;

            this.observacionRevision =
              respuesta
                .justificacion
                .revision
                .observaciones ||
              '';

            this.observacionOriginalModal =
              this.observacionRevision;

            const fut =
              respuesta
                .justificacion
                .documentos
                .fut;

            const sustento =
              respuesta
                .justificacion
                .documentos
                .sustento;

            if (fut.disponible) {
              this.seleccionarDocumento(
                'fut'
              );
            } else if (
              sustento.disponible
            ) {
              this.seleccionarDocumento(
                'sustento'
              );
            } else {
              this.documentoActivoTipo =
                'fut';

              this.documentoError =
                this.obtenerMensajeDocumento(
                  fut
                );
            }

            this.actualizarVista();
          },

          error: (
            error:
              HttpErrorResponse
          ) => {
            this.procesarError(
              error,
              'No se pudo cargar la solicitud'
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
      this.detalle
        ?.solicitud
        .estado ===
        'pendiente' &&
      this.observacionRevision
        .trim() !==
      this.observacionOriginalModal
        .trim();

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

    this.detalleSubscription
      ?.unsubscribe();

    this.documentoSubscription
      ?.unsubscribe();

    this.modalAbierto =
      false;

    this.cargandoDetalle =
      false;

    this.detalle =
      null;

    this.observacionRevision =
      '';

    this.observacionOriginalModal =
      '';

    this.documentoActivoTipo =
      null;

    this.documentoError =
      '';

    this.liberarVistaDocumento();

    document.body.style.overflow =
      '';

    this.actualizarVista();
  }

  /* =======================================================
     DOCUMENTOS
  ======================================================= */

  get documentoActivo():
    DocumentoJustificacion | null {
    if (
      !this.detalle ||
      !this.documentoActivoTipo
    ) {
      return null;
    }

    return this.detalle
      .documentos[
        this.documentoActivoTipo
      ];
  }

  seleccionarDocumento(
    tipo:
      TipoDocumento
  ): void {
    if (!this.detalle) {
      return;
    }

    const documento =
      this.detalle
        .documentos[tipo];

    this.documentoActivoTipo =
      tipo;

    this.documentoError =
      '';

    this.liberarVistaDocumento();

    if (
      !documento.disponible ||
      !documento.idArchivo
    ) {
      this.documentoError =
        this.obtenerMensajeDocumento(
          documento
        );

      this.actualizarVista();

      return;
    }

    this.cargarDocumento(
      documento
    );
  }

  private cargarDocumento(
    documento:
      DocumentoJustificacion
  ): void {
    if (
      !documento.idArchivo
    ) {
      return;
    }

    const idPeticion =
      ++this.numeroPeticionDocumento;

    this.documentoSubscription
      ?.unsubscribe();

    this.documentoCargando =
      true;

    this.documentoError =
      '';

    this.actualizarVista();

    this.documentoSubscription =
      this.http
        .get(
          `${this.api}/documentos/${documento.idArchivo}/ver`,
          {
            headers:
              this.obtenerHeaders(),

            responseType:
              'blob'
          }
        )
        .pipe(
          takeUntil(
            this.destroy$
          ),

          finalize(() => {
            if (
              idPeticion ===
              this.numeroPeticionDocumento
            ) {
              this.documentoCargando =
                false;

              this.actualizarVista();
            }
          })
        )
        .subscribe({
          next: (blob) => {
            if (
              idPeticion !==
              this.numeroPeticionDocumento
            ) {
              return;
            }

            if (
              !blob ||
              blob.size === 0
            ) {
              this.documentoError =
                'El documento recibido está vacío.';

              this.actualizarVista();

              return;
            }

            this.documentoBlob =
              blob;

            this.documentoUrl =
              URL.createObjectURL(
                blob
              );

            this.documentoUrlSeguro =
              this.sanitizer
                .bypassSecurityTrustResourceUrl(
                  this.documentoUrl
                );

            this.actualizarVista();
          },

          error: (
            error:
              HttpErrorResponse
          ) => {
            console.error(
              'Error cargando documento:',
              error
            );

            this.documentoError =
              error.status === 404
                ? 'El documento ya no está disponible.'
                : 'No fue posible visualizar el documento PDF.';

            this.actualizarVista();

            if (
              error.status === 401
            ) {
              this.manejarSesionExpirada();
            }
          }
        });
  }

  private liberarVistaDocumento():
    void {
    if (this.documentoUrl) {
      URL.revokeObjectURL(
        this.documentoUrl
      );
    }

    this.documentoBlob =
      null;

    this.documentoUrl =
      null;

    this.documentoUrlSeguro =
      null;

    this.documentoCargando =
      false;
  }

  descargarDocumento(
    documento:
      DocumentoJustificacion
  ): void {
    if (
      !documento.disponible ||
      !documento.idArchivo
    ) {
      return;
    }

    if (
      this.documentoActivo
        ?.idArchivo ===
        documento.idArchivo &&
      this.documentoBlob
    ) {
      this.guardarBlob(
        this.documentoBlob,
        documento.nombreOriginal ||
        'documento.pdf'
      );

      return;
    }

    Swal.fire({
      title:
        'Preparando documento',

      text:
        'Espere un momento mientras se recupera el archivo.',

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
      .get(
        `${this.api}/documentos/${documento.idArchivo}/ver`,
        {
          headers:
            this.obtenerHeaders(),

          responseType:
            'blob'
        }
      )
      .pipe(
        takeUntil(
          this.destroy$
        )
      )
      .subscribe({
        next: (blob) => {
          Swal.close();

          this.guardarBlob(
            blob,
            documento.nombreOriginal ||
            'documento.pdf'
          );
        },

        error: (
          error:
            HttpErrorResponse
        ) => {
          Swal.close();

          this.procesarError(
            error,
            'No se pudo descargar el documento'
          );
        }
      });
  }

  abrirDocumentoNuevaPestana(
    documento:
      DocumentoJustificacion
  ): void {
    if (
      !documento.disponible ||
      !documento.idArchivo
    ) {
      return;
    }

    const nuevaVentana =
      window.open(
        '',
        '_blank'
      );

    if (!nuevaVentana) {
      Swal.fire({
        icon: 'warning',

        title:
          'Ventana bloqueada',

        text:
          'El navegador bloqueó la nueva pestaña. Permite las ventanas emergentes para este sitio.',

        confirmButtonText:
          'Aceptar',

        confirmButtonColor:
          '#2563eb'
      });

      return;
    }

    nuevaVentana.document.write(
      '<p style="font-family:Arial;padding:24px">Cargando documento...</p>'
    );

    this.http
      .get(
        `${this.api}/documentos/${documento.idArchivo}/ver`,
        {
          headers:
            this.obtenerHeaders(),

          responseType:
            'blob'
        }
      )
      .pipe(
        takeUntil(
          this.destroy$
        )
      )
      .subscribe({
        next: (blob) => {
          const url =
            URL.createObjectURL(
              blob
            );

          nuevaVentana.location.href =
            url;

          window.setTimeout(
            () => {
              URL.revokeObjectURL(
                url
              );
            },
            60000
          );
        },

        error: (
          error:
            HttpErrorResponse
        ) => {
          nuevaVentana.close();

          this.procesarError(
            error,
            'No se pudo abrir el documento'
          );
        }
      });
  }

  private guardarBlob(
    blob: Blob,
    nombre: string
  ): void {
    const url =
      URL.createObjectURL(
        blob
      );

    const enlace =
      document.createElement(
        'a'
      );

    enlace.href =
      url;

    enlace.download =
      nombre;

    enlace.style.display =
      'none';

    document.body.appendChild(
      enlace
    );

    enlace.click();
    enlace.remove();

    window.setTimeout(
      () => {
        URL.revokeObjectURL(
          url
        );
      },
      1000
    );
  }

  obtenerMensajeDocumento(
    documento:
      DocumentoJustificacion
  ): string {
    switch (
      documento.estado
    ) {
      case 'historico_no_disponible':

        return 'La solicitud conserva una referencia histórica, pero el PDF todavía no fue migrado a PostgreSQL.';

      case 'inactivo':

        return 'El documento se encuentra inactivo y no puede visualizarse.';

      case 'no_presentado':

        return 'El becario no presentó este documento.';

      default:

        return 'El documento no está disponible.';
    }
  }

  /* =======================================================
     APROBAR Y RECHAZAR
  ======================================================= */

  async aprobarSolicitud():
    Promise<void> {
    if (
      !this.detalle ||
      !this.detalle
        .permisos
        .puedeAprobar ||
      this.procesandoDecision
    ) {
      return;
    }

    const confirmacion =
      await Swal.fire({
        icon: 'question',

        title:
          'Aprobar justificación',

        text:
          `La falta del ${this.formatearFecha(
            this.detalle
              .inasistencia
              .fecha
          )}, correspondiente al servicio de ${this.servicioEtiqueta(
            this.detalle
              .inasistencia
              .servicio
          ).toLowerCase()}, será registrada como falta justificada.`,

        showCancelButton:
          true,

        confirmButtonText:
          'Aprobar solicitud',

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

    this.resolverSolicitud(
      'aprobada'
    );
  }

  async rechazarSolicitud():
    Promise<void> {
    if (
      !this.detalle ||
      !this.detalle
        .permisos
        .puedeRechazar ||
      this.procesandoDecision
    ) {
      return;
    }

    const observacion =
      this.observacionRevision
        .trim();

    if (!observacion) {
      await Swal.fire({
        icon: 'warning',

        title:
          'Indica el motivo del rechazo',

        text:
          'La observación de revisión es obligatoria para rechazar una justificación.',

        confirmButtonText:
          'Entendido',

        confirmButtonColor:
          '#2563eb',

        background:
          '#ffffff',

        color:
          '#1e293b'
      });

      return;
    }

    const confirmacion =
      await Swal.fire({
        icon: 'warning',

        title:
          'Rechazar justificación',

        text:
          'La asistencia continuará registrada como falta injustificada y seguirá contabilizándose para las reglas de retiro.',

        showCancelButton:
          true,

        confirmButtonText:
          'Rechazar solicitud',

        cancelButtonText:
          'Cancelar',

        confirmButtonColor:
          '#dc2626',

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

    this.resolverSolicitud(
      'rechazada'
    );
  }

  private resolverSolicitud(
    decision:
      'aprobada' |
      'rechazada'
  ): void {
    if (!this.detalle) {
      return;
    }

    const idJustificacion =
      this.detalle
        .idJustificacion;

    this.resolucionSubscription
      ?.unsubscribe();

    this.procesandoDecision =
      true;

    this.actualizarVista();

    Swal.fire({
      title:
        decision ===
        'aprobada'
          ? 'Aprobando justificación'
          : 'Rechazando justificación',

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

    this.resolucionSubscription =
      this.http
        .post<RespuestaResolucion>(
          `${this.api}/asistenta/justificaciones/${idJustificacion}/${
            decision ===
            'aprobada'
              ? 'aprobar'
              : 'rechazar'
          }`,

          {
            observacionesRevision:
              this.observacionRevision
                .trim() ||
              null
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

            this.detalle =
              respuesta.justificacion;

            this.observacionRevision =
              respuesta
                .justificacion
                .revision
                .observaciones ||
              '';

            this.observacionOriginalModal =
              this.observacionRevision;

            this.justificaciones =
              this.justificaciones.map(
                (item) =>
                  item.idJustificacion ===
                  idJustificacion
                    ? respuesta.justificacion
                    : item
              );

            this.cargarListado(
              true
            );

            this.actualizarVista();

            Swal.fire({
              icon: 'success',

              title:
                decision ===
                'aprobada'
                  ? 'Justificación aprobada'
                  : 'Justificación rechazada',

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
          },

          error: (
            error:
              HttpErrorResponse
          ) => {
            Swal.close();

            if (
              error.status === 409 &&
              error.error?.codigo ===
                'JUSTIFICACION_YA_REVISADA'
            ) {
              Swal.fire({
                icon: 'warning',

                title:
                  'Solicitud actualizada',

                text:
                  error.error?.mensaje ||
                  'Esta solicitud ya fue revisada por otro usuario.',

                confirmButtonText:
                  'Actualizar',

                confirmButtonColor:
                  '#2563eb'
              }).then(() => {
                this.cargarListado(
                  true
                );

                if (this.detalle) {
                  this.abrirDetalle(
                    this.detalle
                  );
                }
              });

              return;
            }

            this.procesarError(
              error,
              'No se pudo resolver la justificación'
            );
          }
        });
  }

  /* =======================================================
     GETTERS DEL MODAL
  ======================================================= */

  get solicitudPendiente():
    boolean {
    return (
      this.detalle
        ?.solicitud
        .estado ===
      'pendiente'
    );
  }

  get puedeAprobar():
    boolean {
    return Boolean(
      this.detalle
        ?.permisos
        .puedeAprobar &&
      !this.procesandoDecision
    );
  }

  get puedeRechazar():
    boolean {
    return Boolean(
      this.detalle
        ?.permisos
        .puedeRechazar &&
      this.observacionRevision
        .trim()
        .length >
        0 &&
      !this.procesandoDecision
    );
  }

  get caracteresObservacion():
    number {
    return this
      .observacionRevision
      .length;
  }

  /* =======================================================
     FORMATOS
  ======================================================= */

  formatearFecha(
    valor:
      string |
      null
  ): string {
    if (!valor) {
      return 'Sin fecha';
    }

    const fechaTexto =
      String(valor)
        .slice(
          0,
          10
        );

    const [
      anio,
      mes,
      dia
    ] = fechaTexto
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
          day: '2-digit',
          month: '2-digit',
          year: 'numeric'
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

  formatearFechaHora(
    valor:
      string |
      null
  ): string {
    if (!valor) {
      return 'Sin fecha';
    }

    const fecha =
      new Date(valor);

    if (
      Number.isNaN(
        fecha.getTime()
      )
    ) {
      return valor;
    }

    return new Intl
      .DateTimeFormat(
        'es-PE',
        {
          timeZone:
            'America/Lima',

          day:
            '2-digit',

          month:
            '2-digit',

          year:
            'numeric',

          hour:
            '2-digit',

          minute:
            '2-digit',

          hour12:
            true
        }
      )
      .format(fecha);
  }

  servicioEtiqueta(
    servicio:
      string |
      null
  ): string {
    if (
      servicio ===
      'desayuno'
    ) {
      return 'Desayuno';
    }

    if (
      servicio ===
      'almuerzo'
    ) {
      return 'Almuerzo';
    }

    return servicio ||
      'Sin servicio';
  }

  estadoAsistenciaEtiqueta(
    estado:
      string |
      null
  ): string {
    const etiquetas:
      Record<string, string> = {
        presente:
          'Presente',

        falta_injustificada:
          'Falta injustificada',

        falta_justificada:
          'Falta justificada'
      };

    if (!estado) {
      return 'Sin estado';
    }

    return etiquetas[estado] ||
      estado;
  }

  obtenerCicloRomano(
    ciclo:
      number |
      null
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

    return ciclos[ciclo] ||
      String(ciclo);
  }

  formatearTamano(
    bytes:
      number |
      null
  ): string {
    if (
      bytes === null ||
      bytes === undefined
    ) {
      return 'Tamaño no disponible';
    }

    if (bytes < 1024) {
      return `${bytes} B`;
    }

    if (
      bytes <
      1024 * 1024
    ) {
      return `${
        (
          bytes /
          1024
        ).toFixed(1)
      } KB`;
    }

    return `${
      (
        bytes /
        (
          1024 *
          1024
        )
      ).toFixed(2)
    } MB`;
  }

  claseFila(
    justificacion:
      Justificacion
  ): string {
    if (
      justificacion
        .solicitud
        .estado ===
      'aprobada'
    ) {
      return 'row-approved';
    }

    if (
      justificacion
        .solicitud
        .estado ===
      'rechazada'
    ) {
      return 'row-rejected';
    }

    if (
      justificacion
        .solicitud
        .estado ===
      'vencida'
    ) {
      return 'row-expired';
    }

    if (
      !justificacion
        .solicitud
        .plazoCumplido
    ) {
      return 'row-late';
    }

    return '';
  }

  claseEstado(
    estado:
      EstadoJustificacion
  ): string {
    return `status-${estado}`;
  }

  trackByJustificacion(
    _: number,
    justificacion:
      Justificacion
  ): number {
    return justificacion
      .idJustificacion;
  }
}