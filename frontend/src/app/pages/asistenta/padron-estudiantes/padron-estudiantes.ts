import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild
} from '@angular/core';

import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import {
  HttpClient,
  HttpErrorResponse,
  HttpEvent,
  HttpEventType,
  HttpHeaders,
  HttpParams,
  HttpRequest,
  HttpResponse
} from '@angular/common/http';

import {
  DomSanitizer,
  SafeResourceUrl
} from '@angular/platform-browser';

import { Router } from '@angular/router';

import {
  Subject,
  Subscription,
  debounceTime,
  distinctUntilChanged,
  filter,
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
   INTERFACES
========================================================= */

interface ResumenPadron {
  total: number;
  activos: number;
  suspendidos: number;
  retirados: number;
}

interface EscuelaFiltro {
  id: number;
  nombre: string;
  cantidadBecarios?: number;
}

interface FiltrosDisponibles {
  estados: Array<{
    valor: string;
    etiqueta: string;
  }>;

  servicios: Array<{
    valor: string;
    etiqueta: string;
  }>;

  escuelas: EscuelaFiltro[];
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

interface FichaSocioeconomica {
  registrada: boolean;
  estado: 'registrada' | 'sin_registrar';

  idFicha: number | null;
  idArchivo: number | null;

  nombreArchivo: string | null;
  mimeType: string | null;
  tamanoBytes: number | null;

  fechaRegistro: string | null;
  fechaSubida: string | null;

  registradoPor: number | null;
  codigoRegistrador: string | null;

  observaciones: string | null;
}

interface Becario {
  idBecario: number;
  codigoBecario: string;

  idUsuario: number;
  codigoUsuario: string;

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

  servicios: {
    desayuno: boolean;
    almuerzo: boolean;
  };

  estado: 'activo' | 'suspendido' | 'retirado';
  estadoBase: string;
  estadoEtiqueta: string;

  fechaInicio: string | null;
  fechaFin: string | null;
  fechaRetiro: string | null;
  tipoRetiro: string | null;

  fichaSocioeconomica: FichaSocioeconomica;

  contacto?: {
    email: string | null;
    celular: string | null;
    estadoCuenta: string | null;
  };
}

interface RespuestaPadron {
  ok: boolean;
  resumen: ResumenPadron;
  filtrosDisponibles: FiltrosDisponibles;
  paginacion: Paginacion;
  becarios: Becario[];
}

interface RespuestaDetalle {
  ok: boolean;
  becario: Becario;
}

interface RespuestaFicha {
  ok: boolean;
  mensaje: string;
  operacion: 'registro' | 'reemplazo';

  ficha: {
    id: number;
    idBecario: number;
    idArchivo: number;
    fechaRegistro: string;
    registradoPor: number;
    observaciones: string | null;
  };

  archivo: {
    id: number;
    nombreOriginal: string;
    mimeType: string;
    tamanoBytes: number;
    fechaSubida: string;
    activo: boolean;
  };
}

interface ItemPaginacion {
  tipo: 'pagina' | 'separador';
  valor?: number;
}

/* =========================================================
   COMPONENTE
========================================================= */

@Component({
  selector: 'app-padron-estudiantes',

  standalone: true,

  imports: [
    CommonModule,
    FormsModule
  ],

  templateUrl: './padron-estudiantes.html',
  styleUrl: './padron-estudiantes.scss'
})
export class PadronEstudiantes
  implements OnInit, OnDestroy {

  @ViewChild('inputFicha')
  inputFicha?: ElementRef<HTMLInputElement>;

  private readonly api =
    environment.apiUrl.replace(/\/$/, '');

  private readonly destroy$ =
    new Subject<void>();

  private readonly buscador$ =
    new Subject<string>();

  private readonly maxPdfBytes =
    3 * 1024 * 1024;

  private readonly intervaloActualizacionMs =
    60_000;

  /*
   * Cancela la consulta anterior del padrón cuando el usuario
   * cambia rápidamente un filtro, la página o el ordenamiento.
   */
  private padronSubscription?: Subscription;

  /*
   * Identifica la petición más reciente para evitar que una
   * respuesta antigua reemplace los resultados actuales.
   */
  private numeroPeticion = 0;

  /*
   * Evita solicitar una actualización visual después de que
   * el componente haya sido destruido.
   */
  private componenteDestruido = false;

  /* =======================================================
     ESTADO GENERAL
  ======================================================= */

  cargandoInicial = true;
  cargandoTabla = false;
  errorCarga = false;

  resumen: ResumenPadron = {
    total: 0,
    activos: 0,
    suspendidos: 0,
    retirados: 0
  };

  becarios: Becario[] = [];
  escuelas: EscuelaFiltro[] = [];

  limitesDisponibles: number[] = [
    5,
    10,
    25,
    50
  ];

  paginacion: Paginacion = {
    pagina: 1,
    limite: 10,
    totalRegistros: 0,
    totalPaginas: 0,
    desde: 0,
    hasta: 0,
    tieneAnterior: false,
    tieneSiguiente: false
  };

  /* =======================================================
     FILTROS Y ORDENAMIENTO
  ======================================================= */

  buscar = '';
  estado = 'todos';

  escuela: number | 'todos' =
    'todos';

  servicio = 'todos';

  pagina = 1;
  limite = 10;

  orden = 'nombre';

  direccion: 'asc' | 'desc' =
    'asc';

  /* =======================================================
     MODAL Y DETALLE
  ======================================================= */

  modalAbierto = false;
  cargandoDetalle = false;

  becarioSeleccionado: Becario | null =
    null;

  /* =======================================================
     PDF
  ======================================================= */

  cargandoPdf = false;
  errorPdf = false;

  pdfUrlSegura: SafeResourceUrl | null =
    null;

  private pdfObjectUrl: string | null =
    null;

  esPrevisualizacionLocal = false;

  archivoSeleccionado: File | null =
    null;

  observacionesFicha = '';

  arrastrandoArchivo = false;
  subiendoFicha = false;

  progresoSubida = 0;

  constructor(
    private readonly http: HttpClient,
    private readonly auth: AuthService,
    private readonly router: Router,
    private readonly sanitizer: DomSanitizer,
    private readonly cdr: ChangeDetectorRef
  ) {}

  /* =======================================================
     DETECCIÓN DE CAMBIOS
  ======================================================= */

  /**
   * Notifica a Angular que el estado del componente cambió.
   *
   * Soluciona el problema en el que los datos llegaban desde
   * el backend, pero la pantalla no se actualizaba hasta que
   * el usuario hacía clic en otra parte.
   */
  private actualizarVista(): void {
    if (this.componenteDestruido) {
      return;
    }

    this.cdr.markForCheck();
  }

  /* =======================================================
     CICLO DE VIDA
  ======================================================= */

  ngOnInit(): void {
    this.configurarBusqueda();
    this.cargarPadron();

    /*
     * Actualización automática y silenciosa.
     * Solo se ejecuta si la pestaña está visible.
     */
    interval(
      this.intervaloActualizacionMs
    )
      .pipe(
        filter(() =>
          document.visibilityState === 'visible' &&
          !this.subiendoFicha
        ),
        takeUntil(this.destroy$)
      )
      .subscribe(() => {
        this.cargarPadron(true);
      });
  }

  ngOnDestroy(): void {
    this.componenteDestruido = true;

    this.padronSubscription?.unsubscribe();

    this.destroy$.next();
    this.destroy$.complete();

    this.liberarPdfUrl();

    document.body.style.overflow = '';
  }

  @HostListener('document:keydown.escape')
  alPresionarEscape(): void {
    if (
      this.modalAbierto &&
      !this.subiendoFicha
    ) {
      this.cerrarModal();
    }
  }

  /* =======================================================
     AUTENTICACIÓN
  ======================================================= */

  private obtenerHeaders(): HttpHeaders {
    const token =
      this.auth.obtenerToken();

    return new HttpHeaders({
      Authorization: `Bearer ${token || ''}`
    });
  }

  private manejarSesionExpirada(): void {
    this.auth.cerrarSesion();

    Swal.fire({
      icon: 'warning',
      title: 'Sesión finalizada',
      text:
        'Tu sesión ha expirado. Inicia sesión nuevamente.',
      confirmButtonText: 'Aceptar',
      confirmButtonColor: '#2563eb',
      allowOutsideClick: false,
      allowEscapeKey: false,
      background: '#ffffff',
      color: '#1e293b'
    }).then(() => {
      this.router.navigate(['/login']);
    });
  }

  private procesarError(
    error: HttpErrorResponse,
    titulo: string,
    mostrarAlerta = true
  ): void {
    console.error(titulo, error);

    if (error.status === 401) {
      this.manejarSesionExpirada();
      return;
    }

    if (error.status === 403) {
      if (mostrarAlerta) {
        Swal.fire({
          icon: 'error',
          title: 'Acceso restringido',
          text:
            error.error?.mensaje ||
            'No tienes autorización para realizar esta acción.',
          confirmButtonText: 'Aceptar',
          confirmButtonColor: '#2563eb',
          background: '#ffffff',
          color: '#1e293b'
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
        confirmButtonText: 'Aceptar',
        confirmButtonColor: '#2563eb',
        background: '#ffffff',
        color: '#1e293b'
      });
    }
  }

  /* =======================================================
     PADRÓN
  ======================================================= */

  cargarPadron(
    silencioso = false
  ): void {
    const idPeticion =
      ++this.numeroPeticion;

    /*
     * Cancela la solicitud anterior antes de iniciar una nueva.
     */
    this.padronSubscription?.unsubscribe();

    if (!silencioso) {
      if (this.becarios.length === 0) {
        this.cargandoInicial = true;
      } else {
        this.cargandoTabla = true;
      }

      this.errorCarga = false;
    }

    /*
     * Hace visible inmediatamente el estado de carga.
     */
    this.actualizarVista();

    let params = new HttpParams()
      .set(
        'buscar',
        this.buscar.trim()
      )
      .set(
        'estado',
        this.estado
      )
      .set(
        'servicio',
        this.servicio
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
        'orden',
        this.orden
      )
      .set(
        'direccion',
        this.direccion
      );

    params = params.set(
      'escuela',
      this.escuela === 'todos'
        ? 'todos'
        : String(this.escuela)
    );

    this.padronSubscription =
      this.http
        .get<RespuestaPadron>(
          `${this.api}/asistenta/becarios`,
          {
            headers:
              this.obtenerHeaders(),

            params
          }
        )
        .pipe(
          takeUntil(this.destroy$),

          finalize(() => {
            if (
              idPeticion ===
              this.numeroPeticion
            ) {
              this.cargandoInicial = false;
              this.cargandoTabla = false;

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

            this.resumen =
              respuesta.resumen;

            this.becarios =
              respuesta.becarios;

            this.paginacion =
              respuesta.paginacion;

            this.pagina =
              respuesta.paginacion.pagina;

            this.limite =
              respuesta.paginacion.limite;

            const escuelasRespuesta =
              respuesta
                .filtrosDisponibles
                ?.escuelas;

            if (
              escuelasRespuesta?.length
            ) {
              this.escuelas =
                escuelasRespuesta;
            }

            const limitesRespuesta =
              respuesta
                .filtrosDisponibles
                ?.limites;

            if (
              limitesRespuesta?.length
            ) {
              this.limitesDisponibles =
                limitesRespuesta;
            }

            this.errorCarga = false;

            /*
             * Actualiza tabla, indicadores y paginación
             * sin esperar otro clic.
             */
            this.actualizarVista();
          },

          error: (
            error: HttpErrorResponse
          ) => {
            if (
              idPeticion !==
              this.numeroPeticion
            ) {
              return;
            }

            if (!silencioso) {
              this.errorCarga = true;
            }

            this.actualizarVista();

            this.procesarError(
              error,
              'No se pudo cargar el padrón',
              !silencioso
            );
          }
        });
  }

  reintentarCarga(): void {
    this.cargarPadron();
  }

  /* =======================================================
     BÚSQUEDA Y FILTROS
  ======================================================= */

  private configurarBusqueda(): void {
    this.buscador$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        takeUntil(this.destroy$)
      )
      .subscribe(() => {
        this.pagina = 1;
        this.cargarPadron();
      });
  }

  alCambiarBusqueda(
    valor: string
  ): void {
    this.buscar = valor;

    this.buscador$.next(
      valor.trim()
    );
  }

  aplicarFiltros(): void {
    this.pagina = 1;
    this.cargarPadron();
  }

  limpiarFiltros(): void {
    this.buscar = '';
    this.estado = 'todos';
    this.escuela = 'todos';
    this.servicio = 'todos';

    this.orden = 'nombre';
    this.direccion = 'asc';

    this.pagina = 1;

    this.actualizarVista();
    this.cargarPadron();
  }

  get hayFiltrosActivos(): boolean {
    return Boolean(
      this.buscar.trim() ||
      this.estado !== 'todos' ||
      this.escuela !== 'todos' ||
      this.servicio !== 'todos'
    );
  }

  /* =======================================================
     ORDENAMIENTO
  ======================================================= */

  cambiarOrden(
    columna: string
  ): void {
    if (this.orden === columna) {
      this.direccion =
        this.direccion === 'asc'
          ? 'desc'
          : 'asc';
    } else {
      this.orden = columna;
      this.direccion = 'asc';
    }

    this.pagina = 1;

    this.actualizarVista();
    this.cargarPadron();
  }

  getIndicadorOrden(
    columna: string
  ): string {
    if (this.orden !== columna) {
      return '';
    }

    return this.direccion === 'asc'
      ? '↑'
      : '↓';
  }

  /* =======================================================
     PAGINACIÓN
  ======================================================= */

  cambiarLimite(
    nuevoLimite: number
  ): void {
    this.limite =
      Number(nuevoLimite);

    this.pagina = 1;

    this.actualizarVista();
    this.cargarPadron();
  }

  irPagina(
    pagina: number | undefined
  ): void {
    if (
      !pagina ||
      pagina < 1 ||
      pagina >
        this.paginacion.totalPaginas ||
      pagina === this.pagina
    ) {
      return;
    }

    this.pagina = pagina;

    this.actualizarVista();
    this.cargarPadron();
  }

  paginaAnterior(): void {
    if (
      this.paginacion.tieneAnterior
    ) {
      this.irPagina(
        this.pagina - 1
      );
    }
  }

  paginaSiguiente(): void {
    if (
      this.paginacion.tieneSiguiente
    ) {
      this.irPagina(
        this.pagina + 1
      );
    }
  }

  get itemsPaginacion():
    ItemPaginacion[] {
    const total =
      this.paginacion.totalPaginas;

    const actual =
      this.pagina;

    if (total <= 7) {
      return Array.from(
        {
          length: total
        },
        (_, indice) => ({
          tipo: 'pagina' as const,
          valor: indice + 1
        })
      );
    }

    const items: ItemPaginacion[] = [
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
     MODAL DEL BECARIO
  ======================================================= */

  abrirDetalle(
    becario: Becario
  ): void {
    this.modalAbierto = true;

    /*
     * Muestra inmediatamente la información disponible
     * en la fila mientras llega el detalle completo.
     */
    this.becarioSeleccionado =
      becario;

    this.cargandoDetalle = true;

    this.archivoSeleccionado =
      null;

    this.observacionesFicha = '';
    this.errorPdf = false;

    document.body.style.overflow =
      'hidden';

    /*
     * Abre el modal sin esperar un segundo clic.
     */
    this.actualizarVista();

    this.cargarDetalle(
      becario.idBecario
    );
  }

  private cargarDetalle(
    idBecario: number,
    silencioso = false
  ): void {
    if (!silencioso) {
      this.cargandoDetalle = true;
      this.actualizarVista();
    }

    this.http
      .get<RespuestaDetalle>(
        `${this.api}/asistenta/becarios/${idBecario}`,
        {
          headers:
            this.obtenerHeaders()
        }
      )
      .pipe(
        takeUntil(this.destroy$),

        finalize(() => {
          this.cargandoDetalle = false;
          this.actualizarVista();
        })
      )
      .subscribe({
        next: (respuesta) => {
          this.becarioSeleccionado =
            respuesta.becario;

          const ficha =
            respuesta
              .becario
              .fichaSocioeconomica;

          /*
           * Actualiza el lado derecho del modal de inmediato.
           */
          this.actualizarVista();

          if (
            ficha.registrada &&
            ficha.idArchivo
          ) {
            this.cargarPdf(
              ficha.idArchivo,
              silencioso
            );
          } else {
            this.liberarPdfUrl();

            this.errorPdf = false;
            this.cargandoPdf = false;

            this.actualizarVista();
          }
        },

        error: (
          error: HttpErrorResponse
        ) => {
          this.actualizarVista();

          this.procesarError(
            error,
            'No se pudo cargar el becario',
            !silencioso
          );

          if (!silencioso) {
            this.cerrarModal();
          }
        }
      });
  }

  cerrarModal(): void {
    if (this.subiendoFicha) {
      return;
    }

    this.modalAbierto = false;
    this.cargandoDetalle = false;

    this.becarioSeleccionado =
      null;

    this.archivoSeleccionado =
      null;

    this.observacionesFicha = '';

    this.arrastrandoArchivo = false;

    this.esPrevisualizacionLocal =
      false;

    this.liberarPdfUrl();
    this.limpiarInputArchivo();

    document.body.style.overflow = '';

    this.actualizarVista();
  }

  /* =======================================================
     PDF
  ======================================================= */

  private cargarPdf(
    idArchivo: number,
    silencioso = false
  ): void {
    this.liberarPdfUrl();

    this.cargandoPdf = true;
    this.errorPdf = false;

    this.esPrevisualizacionLocal =
      false;

    this.actualizarVista();

    this.http
      .get(
        `${this.api}/documentos/${idArchivo}/ver`,
        {
          headers:
            this.obtenerHeaders(),

          responseType: 'blob'
        }
      )
      .pipe(
        takeUntil(this.destroy$),

        finalize(() => {
          this.cargandoPdf = false;
          this.actualizarVista();
        })
      )
      .subscribe({
        next: (blob) => {
          this.pdfObjectUrl =
            URL.createObjectURL(blob);

          this.pdfUrlSegura =
            this.sanitizer
              .bypassSecurityTrustResourceUrl(
                this.pdfObjectUrl
              );

          /*
           * Hace aparecer el iframe sin esperar otro clic.
           */
          this.actualizarVista();
        },

        error: (
          error: HttpErrorResponse
        ) => {
          this.errorPdf = true;

          this.actualizarVista();

          this.procesarError(
            error,
            'No se pudo visualizar la ficha',
            !silencioso
          );
        }
      });
  }

  private liberarPdfUrl(): void {
    if (this.pdfObjectUrl) {
      URL.revokeObjectURL(
        this.pdfObjectUrl
      );
    }

    this.pdfObjectUrl = null;
    this.pdfUrlSegura = null;
  }

  abrirPdfEnOtraPestana(): void {
    if (!this.pdfObjectUrl) {
      return;
    }

    window.open(
      this.pdfObjectUrl,
      '_blank',
      'noopener,noreferrer'
    );
  }

  /* =======================================================
     SELECCIÓN DE ARCHIVO
  ======================================================= */

  seleccionarArchivo(
    evento: Event
  ): void {
    const elemento =
      evento.target;

    if (
      !(elemento instanceof HTMLInputElement)
    ) {
      return;
    }

    const archivo =
      elemento.files?.item(0);

    if (!archivo) {
      return;
    }

    this.procesarArchivoSeleccionado(
      archivo
    );
  }

  alArrastrarSobre(
    evento: DragEvent
  ): void {
    evento.preventDefault();
    evento.stopPropagation();

    this.arrastrandoArchivo = true;

    this.actualizarVista();
  }

  alSalirArrastre(
    evento: DragEvent
  ): void {
    evento.preventDefault();
    evento.stopPropagation();

    this.arrastrandoArchivo = false;

    this.actualizarVista();
  }

  alSoltarArchivo(
    evento: DragEvent
  ): void {
    evento.preventDefault();
    evento.stopPropagation();

    this.arrastrandoArchivo = false;

    const archivo =
      evento.dataTransfer
        ?.files?.item(0);

    if (archivo) {
      this.procesarArchivoSeleccionado(
        archivo
      );
    } else {
      this.actualizarVista();
    }
  }

  private procesarArchivoSeleccionado(
    archivo: File
  ): void {
    const extension =
      archivo.name
        .split('.')
        .pop()
        ?.toLowerCase();

    const mimeValido = [
      'application/pdf',
      'application/x-pdf',
      ''
    ].includes(
      archivo.type
    );

    if (
      extension !== 'pdf' ||
      !mimeValido
    ) {
      Swal.fire({
        icon: 'warning',
        title: 'Formato no permitido',
        text:
          'Selecciona únicamente un documento en formato PDF.',
        confirmButtonText: 'Aceptar',
        confirmButtonColor: '#2563eb',
        background: '#ffffff',
        color: '#1e293b'
      });

      this.limpiarInputArchivo();
      return;
    }

    if (
      archivo.size >
      this.maxPdfBytes
    ) {
      Swal.fire({
        icon: 'warning',
        title: 'Archivo demasiado grande',
        text:
          'La ficha socioeconómica no debe superar los 3 MB.',
        confirmButtonText: 'Aceptar',
        confirmButtonColor: '#2563eb',
        background: '#ffffff',
        color: '#1e293b'
      });

      this.limpiarInputArchivo();
      return;
    }

    if (archivo.size <= 0) {
      Swal.fire({
        icon: 'warning',
        title: 'Documento vacío',
        text:
          'El documento seleccionado no contiene información.',
        confirmButtonText: 'Aceptar',
        confirmButtonColor: '#2563eb',
        background: '#ffffff',
        color: '#1e293b'
      });

      this.limpiarInputArchivo();
      return;
    }

    this.archivoSeleccionado =
      archivo;

    this.esPrevisualizacionLocal =
      true;

    this.errorPdf = false;

    this.liberarPdfUrl();

    this.pdfObjectUrl =
      URL.createObjectURL(
        archivo
      );

    this.pdfUrlSegura =
      this.sanitizer
        .bypassSecurityTrustResourceUrl(
          this.pdfObjectUrl
        );

    /*
     * Muestra la previsualización sin esperar otro clic.
     */
    this.actualizarVista();
  }

  cancelarArchivoSeleccionado(): void {
    this.archivoSeleccionado =
      null;

    this.observacionesFicha = '';

    this.esPrevisualizacionLocal =
      false;

    this.limpiarInputArchivo();
    this.liberarPdfUrl();

    this.actualizarVista();

    const ficha =
      this.becarioSeleccionado
        ?.fichaSocioeconomica;

    if (
      ficha?.registrada &&
      ficha.idArchivo
    ) {
      this.cargarPdf(
        ficha.idArchivo,
        true
      );
    }
  }

  private limpiarInputArchivo(): void {
    if (
      this.inputFicha
        ?.nativeElement
    ) {
      this.inputFicha
        .nativeElement
        .value = '';
    }
  }

  /* =======================================================
     SUBIR O REEMPLAZAR FICHA
  ======================================================= */

  async subirFicha():
    Promise<void> {
    if (
      !this.becarioSeleccionado ||
      !this.archivoSeleccionado
    ) {
      await Swal.fire({
        icon: 'warning',
        title: 'Documento requerido',
        text:
          'Selecciona la ficha socioeconómica en formato PDF.',
        confirmButtonText: 'Aceptar',
        confirmButtonColor: '#2563eb',
        background: '#ffffff',
        color: '#1e293b'
      });

      return;
    }

    const reemplazando =
      this.becarioSeleccionado
        .fichaSocioeconomica
        .registrada;

    if (reemplazando) {
      const confirmacion =
        await Swal.fire({
          icon: 'warning',
          title: 'Reemplazar ficha',
          text:
            'La ficha actual será sustituida por el nuevo documento.',
          showCancelButton: true,
          confirmButtonText:
            'Sí, reemplazar',
          cancelButtonText:
            'Cancelar',
          confirmButtonColor:
            '#2563eb',
          cancelButtonColor:
            '#64748b',
          reverseButtons: true,
          background: '#ffffff',
          color: '#1e293b'
        });

      if (
        !confirmacion.isConfirmed
      ) {
        return;
      }
    }

    const formData =
      new FormData();

    formData.append(
      'archivo',
      this.archivoSeleccionado
    );

    if (
      this.observacionesFicha
        .trim()
    ) {
      formData.append(
        'observaciones',
        this.observacionesFicha
          .trim()
      );
    }

    const request =
      new HttpRequest(
        'POST',
        `${this.api}/asistenta/becarios/${this.becarioSeleccionado.idBecario}/ficha`,
        formData,
        {
          headers:
            this.obtenerHeaders(),

          reportProgress: true
        }
      );

    this.subiendoFicha = true;
    this.progresoSubida = 0;

    this.actualizarVista();

    Swal.fire({
      title:
        reemplazando
          ? 'Reemplazando ficha'
          : 'Registrando ficha',

      html: `
        <p class="swal-upload-message">
          Procesando el documento PDF…
        </p>

        <div class="swal-upload-track">
          <div
            id="swal-upload-progress"
            class="swal-upload-progress"
            style="width: 0%">
          </div>
        </div>

        <div
          id="swal-upload-percent"
          class="swal-upload-percent">
          0%
        </div>
      `,

      showConfirmButton: false,
      allowOutsideClick: false,
      allowEscapeKey: false,

      background: '#ffffff',
      color: '#1e293b'
    });

    this.http
      .request<RespuestaFicha>(
        request
      )
      .pipe(
        takeUntil(this.destroy$),

        finalize(() => {
          this.subiendoFicha = false;
          this.actualizarVista();
        })
      )
      .subscribe({
        next: (
          evento: HttpEvent<RespuestaFicha>
        ) => {
          if (
            evento.type ===
            HttpEventType.UploadProgress
          ) {
            const total =
              evento.total ||
              this.archivoSeleccionado
                ?.size ||
              1;

            this.progresoSubida =
              Math.round(
                100 *
                evento.loaded /
                total
              );

            this.actualizarBarraSwal(
              this.progresoSubida
            );

            this.actualizarVista();
          }

          if (
            evento instanceof
            HttpResponse
          ) {
            Swal.close();

            const respuesta =
              evento.body;

            const idBecario =
              this.becarioSeleccionado
                ?.idBecario;

            this.archivoSeleccionado =
              null;

            this.observacionesFicha = '';

            this.esPrevisualizacionLocal =
              false;

            this.limpiarInputArchivo();
            this.liberarPdfUrl();

            this.actualizarVista();

            Swal.fire({
              icon: 'success',

              title:
                respuesta?.operacion ===
                'reemplazo'
                  ? 'Ficha reemplazada'
                  : 'Ficha registrada',

              text:
                respuesta?.mensaje ||
                'El documento se guardó correctamente.',

              timer: 1800,
              timerProgressBar: true,
              showConfirmButton: false,

              background: '#ffffff',
              color: '#1e293b'
            });

            if (idBecario) {
              this.cargarDetalle(
                idBecario,
                true
              );
            }

            this.cargarPadron(true);
          }
        },

        error: (
          error: HttpErrorResponse
        ) => {
          Swal.close();

          this.actualizarVista();

          this.procesarError(
            error,
            'No se pudo registrar la ficha'
          );
        }
      });
  }

  private actualizarBarraSwal(
    porcentaje: number
  ): void {
    const contenedor =
      Swal.getHtmlContainer();

    const barra =
      contenedor?.querySelector(
        '#swal-upload-progress'
      ) as HTMLElement | null;

    const texto =
      contenedor?.querySelector(
        '#swal-upload-percent'
      ) as HTMLElement | null;

    if (barra) {
      barra.style.width =
        `${porcentaje}%`;
    }

    if (texto) {
      texto.textContent =
        `${porcentaje}%`;
    }
  }

  /* =======================================================
     DESCARGAR
  ======================================================= */

  descargarFicha(): void {
    const ficha =
      this.becarioSeleccionado
        ?.fichaSocioeconomica;

    if (
      !ficha?.registrada ||
      !ficha.idArchivo
    ) {
      return;
    }

    Swal.fire({
      title: 'Preparando descarga',
      text:
        'Recuperando la ficha socioeconómica…',
      showConfirmButton: false,
      allowOutsideClick: false,
      background: '#ffffff',
      color: '#1e293b',

      didOpen: () => {
        Swal.showLoading();
      }
    });

    this.http
      .get(
        `${this.api}/documentos/${ficha.idArchivo}/descargar`,
        {
          headers:
            this.obtenerHeaders(),

          responseType: 'blob'
        }
      )
      .pipe(
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: (blob) => {
          const url =
            URL.createObjectURL(blob);

          const enlace =
            document.createElement('a');

          enlace.href = url;

          enlace.download =
            ficha.nombreArchivo ||
            `ficha-socioeconomica-${
              this.becarioSeleccionado
                ?.codigoUniversitario ||
              'becario'
            }.pdf`;

          document.body.appendChild(
            enlace
          );

          enlace.click();
          enlace.remove();

          URL.revokeObjectURL(url);

          Swal.fire({
            icon: 'success',
            title: 'Descarga iniciada',
            text:
              'La ficha socioeconómica se descargó correctamente.',
            timer: 1500,
            timerProgressBar: true,
            showConfirmButton: false,
            background: '#ffffff',
            color: '#1e293b'
          });
        },

        error: (
          error: HttpErrorResponse
        ) => {
          Swal.close();

          this.procesarError(
            error,
            'No se pudo descargar la ficha'
          );
        }
      });
  }

  /* =======================================================
     UTILIDADES
  ======================================================= */

  formatearFecha(
    valor: string | null
  ): string {
    if (!valor) {
      return 'No registrada';
    }

    if (
      /^\d{4}-\d{2}-\d{2}$/
        .test(valor)
    ) {
      const [
        anio,
        mes,
        dia
      ] = valor
        .split('-')
        .map(Number);

      return new Intl.DateTimeFormat(
        'es-PE',
        {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric'
        }
      ).format(
        new Date(
          anio,
          mes - 1,
          dia
        )
      );
    }

    return new Intl.DateTimeFormat(
      'es-PE',
      {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone:
          'America/Lima'
      }
    ).format(
      new Date(valor)
    );
  }

  formatearFechaHora(
    valor: string | null
  ): string {
    if (!valor) {
      return 'No registrada';
    }

    return new Intl.DateTimeFormat(
      'es-PE',
      {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone:
          'America/Lima'
      }
    ).format(
      new Date(valor)
    );
  }

  formatearTamano(
    bytes: number | null
  ): string {
    if (
      bytes === null ||
      bytes === undefined
    ) {
      return '—';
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
          bytes / 1024
        ).toFixed(1)
      } KB`;
    }

    return `${
      (
        bytes /
        1024 /
        1024
      ).toFixed(2)
    } MB`;
  }

  formatearPromedio(
    promedio: number | null
  ): string {
    if (
      promedio === null ||
      promedio === undefined
    ) {
      return 'No registrado';
    }

    return Number(
      promedio
    ).toFixed(2);
  }

  obtenerSexo(
    sexo: string | null
  ): string {
    if (sexo === 'M') {
      return 'Masculino';
    }

    if (sexo === 'F') {
      return 'Femenino';
    }

    return 'No registrado';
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

    return ciclos[ciclo] ||
      String(ciclo);
  }

  trackByBecario(
    _: number,
    becario: Becario
  ): number {
    return becario.idBecario;
  }
}