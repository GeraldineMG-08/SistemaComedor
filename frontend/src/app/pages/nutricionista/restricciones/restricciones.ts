import { ChangeDetectorRef, Component, NgZone, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { finalize, Subject, Subscription, takeUntil } from 'rxjs';
import { environment } from '../../../../environments/environment';
import Swal from 'sweetalert2';

interface Restriccion {
  id: number;
  id_becario: number;
  id_tipo_restriccion: number;
  alimentos_restringidos: string;
  fecha_inicio: string;
  fecha_termino: string;
  ruta_sustento: string | null;
  id_archivo_sustento: number | null;
  nombre_archivo_sustento: string | null;
  mime_archivo_sustento: string | null;
  archivo_activo: boolean | null;
  estado: 'activo' | 'inactivo';
  nombre_completo: string;
  codigo_universitario: string;
  nombre_escuela: string;
  nombre_tipo: string;
}

interface RestriccionRespuesta extends Omit<Restriccion, 'id_archivo_sustento'> {
  id_archivo_sustento: number | string | null;
}

interface RespuestaGuardarRestriccion {
  success?: boolean;
  id?: number;
  id_archivo_sustento?: number | null;
  mensaje?: string;
}

interface BecarioBusqueda {
  id_becario: number;
  codigo: string;
  nombre: string;
  dni: string;
  escuela: string;
}

interface TipoRestriccion {
  id: number;
  nombre: string;
}

@Component({
  selector: 'app-restricciones',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './restricciones.html',
  styleUrl: './restricciones.scss',
})
export class Restricciones implements OnInit, OnDestroy {
  readonly MAX_PDF_SIZE = 3 * 1024 * 1024;
  apiUrl = environment.apiUrl;
  uploadBaseUrl = `${environment.apiUrl.replace('/api', '')}/uploads/restricciones/`;

  allRestrictions: Restriccion[] = [];
  filteredRestrictions: Restriccion[] = [];
  tipos: TipoRestriccion[] = [];
  cargandoListado = true;
  errorListado = '';

  // Search & Filters
  searchText = '';
  filterType = 'all';
  filterStatus = 'all';

  // Modals visibility
  mainModalOpen = false;
  searchModalOpen = false;

  // Modal mode: 'create' | 'edit' | 'view'
  modalMode: 'create' | 'edit' | 'view' = 'create';
  selectedFile: File | null = null;
  selectedFileUrl: string | null = null;
  selectedFileSafeUrl: SafeResourceUrl | null = null;
  selectedFileName = '';
  selectedFileType = '';
  archivoExistenteId: number | null = null;
  archivoMarcadoParaEliminar = false;
  guardando = false;
  cargandoDocumento = false;
  errorDocumento = '';
  private componenteDestruido = false;
  private readonly destroy$ = new Subject<void>();
  private cargaDocumentoActual = 0;
  private documentoSubscription: Subscription | null = null;

  // Form Fields
  formId: number | null = null;
  formIdBecario: number | null = null;
  formCodigo = '';
  formEscuela = '---';
  formNombre = 'Seleccione un estudiante mediante el buscador...';
  formTipo = 1;
  formAlimentos = '';
  formInicio = '';
  formTermino = '';

  // Student Search Modal
  studentSearchText = '';
  studentResults: BecarioBusqueda[] = [];
  loadingStudents = false;

  TYPE_STYLES: { [id: number]: { name: string; color: string; bg: string; border: string; icon: string } } = {
    1: { name: 'Alergia', color: 'text-rose-600', bg: 'bg-rose-50', border: 'border-rose-100', icon: 'bi-exclamation-circle-fill' },
    2: { name: 'Intolerancia', color: 'text-orange-600', bg: 'bg-orange-50', border: 'border-orange-100', icon: 'bi-shield-fill-exclamation' },
    3: { name: 'Diabetes', color: 'text-sky-600', bg: 'bg-sky-50', border: 'border-sky-100', icon: 'bi-activity' },
    4: { name: 'Vegetariano', color: 'text-emerald-600', bg: 'bg-emerald-50', border: 'border-emerald-100', icon: 'bi-flower1' },
    5: { name: 'Preferencia', color: 'text-slate-600', bg: 'bg-slate-50', border: 'border-slate-100', icon: 'bi-info-circle-fill' }
  };

  constructor(
    private http: HttpClient,
    private sanitizer: DomSanitizer,
    private cdr: ChangeDetectorRef,
    private ngZone: NgZone
  ) {}

  ngOnInit(): void {
    this.loadTypes();
    this.loadData();
  }

  ngOnDestroy(): void {
    this.componenteDestruido = true;
    this.destroy$.next();
    this.destroy$.complete();
    this.cancelarCargaDocumento();
    this.clearFileState();
  }

  loadTypes(): void {
    this.http.get<TipoRestriccion[]>(`${this.apiUrl}/restricciones/tipos`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
      next: (types) => {
        this.actualizarVista(() => {
          this.tipos = Array.isArray(types) ? types : [];
        });
      },
      error: (err) => {
        console.error('Error cargando tipos:', err);
        this.actualizarVista(() => this.tipos = []);
      }
    });
  }

  loadData(): void {
    this.cargandoListado = true;
    this.errorListado = '';

    this.http.get<RestriccionRespuesta[]>(`${this.apiUrl}/restricciones/listar`)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
      next: (data) => {
        this.actualizarVista(() => {
          this.allRestrictions = Array.isArray(data)
            ? data.map((item) => ({
                ...item,
                id_archivo_sustento: this.normalizarIdArchivo(item.id_archivo_sustento)
              }))
            : [];
          this.applyFilters();
          this.cargandoListado = false;
        });
      },
      error: (err) => {
        console.error('Error cargando restricciones:', err);
        this.actualizarVista(() => {
          this.allRestrictions = [];
          this.filteredRestrictions = [];
          this.cargandoListado = false;
          this.errorListado = 'No fue posible cargar las restricciones alimentarias.';
        });
      }
    });
  }

  applyFilters(): void {
    const search = this.searchText.toLowerCase().trim();
    this.filteredRestrictions = this.allRestrictions.filter(item => {
      const matchText =
        item.nombre_completo.toLowerCase().includes(search) ||
        item.codigo_universitario.toLowerCase().includes(search);
      const matchType = this.filterType === 'all' || String(item.id_tipo_restriccion) === this.filterType;
      const matchStatus = this.filterStatus === 'all' || item.estado === this.filterStatus;

      return matchText && matchType && matchStatus;
    });
  }

  getStyle(typeId: number): any {
    return this.TYPE_STYLES[typeId] || this.TYPE_STYLES[5];
  }

  getInitials(name: string): string {
    if (!name) return 'U';
    return name.split(' ').slice(0, 2).map(n => n[0]).join('').toUpperCase();
  }

  formatDate(dateStr: string): string {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length < 3) return dateStr;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  // --- Modal Open/Close ---
  openModal(mode: 'create' | 'edit' | 'view', item: Restriccion | null = null): void {
    this.modalMode = mode;
    this.cancelarCargaDocumento();
    this.clearFileState();
    this.archivoExistenteId = null;
    this.archivoMarcadoParaEliminar = false;
    this.errorDocumento = '';
    this.cargandoDocumento = false;

    // Reset Form
    this.formId = null;
    this.formIdBecario = null;
    this.formCodigo = '';
    this.formEscuela = '---';
    this.formNombre = 'Seleccione un estudiante mediante el buscador...';
    this.formTipo = this.tipos.length > 0 ? this.tipos[0].id : 1;
    this.formAlimentos = '';
    this.formInicio = this.formatDateForInput(new Date());
    this.formTermino = '';

    this.mainModalOpen = true;
    this.actualizarVista();

    if (mode !== 'create' && item) {
      this.formId = item.id;
      this.formIdBecario = item.id_becario;
      this.formCodigo = item.codigo_universitario;
      this.formEscuela = item.nombre_escuela;
      this.formNombre = item.nombre_completo;
      this.formTipo = item.id_tipo_restriccion;
      this.formAlimentos = item.alimentos_restringidos;
      this.formInicio = item.fecha_inicio;
      this.formTermino = item.fecha_termino;

      this.archivoExistenteId = this.normalizarIdArchivo(item.id_archivo_sustento);
      if (this.archivoExistenteId) {
        this.cargarDocumentoProtegido(item);
      } else if (item.ruta_sustento) {
        this.cargarDocumentoHistorico(item.ruta_sustento);
      } else if (mode === 'view') {
        this.errorDocumento = 'Este registro no tiene un documento de sustento.';
      }
    }
  }

  closeModal(): void {
    this.cancelarCargaDocumento();
    this.mainModalOpen = false;
    this.clearFileState();
    this.archivoExistenteId = null;
    this.archivoMarcadoParaEliminar = false;
    this.cargandoDocumento = false;
    this.errorDocumento = '';
    this.actualizarVista();
  }

  formatDateForInput(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // --- Document File Selection & Visual Previews ---
  onFileSelected(e: any): void {
    const file = e.target.files[0];
    if (!file) return;

    if (!this.esPdfValido(file)) {
      e.target.value = '';
      Swal.fire('Archivo no válido', 'Solo se permiten PDF de máximo 3 MB.', 'warning');
      return;
    }

    this.cancelarCargaDocumento();
    this.actualizarVista(() => {
      this.establecerVistaDocumento(file, file.name, file);
      this.archivoMarcadoParaEliminar = false;
      this.errorDocumento = '';
      this.cargandoDocumento = false;
    });
  }

  private esPdfValido(file: File): boolean {
    return file.name.toLowerCase().endsWith('.pdf') &&
      file.type === 'application/pdf' && file.size <= this.MAX_PDF_SIZE;
  }

  private cargarDocumentoProtegido(item: Restriccion): void {
    const idArchivo = this.normalizarIdArchivo(item.id_archivo_sustento);
    if (!idArchivo) {
      this.actualizarVista(() => {
        this.cargandoDocumento = false;
        this.errorDocumento = 'El identificador del documento no es válido.';
      });
      return;
    }

    const requestId = ++this.cargaDocumentoActual;
    this.documentoSubscription?.unsubscribe();
    this.actualizarVista(() => {
      this.limpiarVistaDocumento();
      this.cargandoDocumento = true;
      this.errorDocumento = '';
    });
    this.documentoSubscription = this.http.get(`${this.apiUrl}/documentos/${idArchivo}/ver`, { responseType: 'blob' })
      .subscribe({
        next: (blob) => {
          if (!this.esCargaDocumentoActual(requestId)) return;
          if (!this.esBlobPdfValido(blob)) {
            this.actualizarVista(() => {
              this.limpiarVistaDocumento();
              this.cargandoDocumento = false;
              this.errorDocumento = blob?.size === 0
                ? 'El documento recibido está vacío.'
                : 'El documento almacenado no contiene un PDF válido.';
            });
            return;
          }
          const pdfBlob = blob.type.toLowerCase() === 'application/pdf'
            ? blob
            : new Blob([blob], { type: 'application/pdf' });
          this.actualizarVista(() => {
            this.establecerVistaDocumento(pdfBlob, item.nombre_archivo_sustento || 'documento.pdf');
            this.errorDocumento = '';
            this.cargandoDocumento = false;
          });
        },
        error: (error) => {
          if (!this.esCargaDocumentoActual(requestId)) return;
          this.actualizarVista(() => {
            this.limpiarVistaDocumento();
            this.cargandoDocumento = false;
            this.errorDocumento = this.obtenerMensajeErrorDocumento(error);
          });
        }
      });
  }

  private cargarDocumentoHistorico(rutaSustento: string): void {
    if (!rutaSustento.toLowerCase().endsWith('.pdf')) {
      this.errorDocumento = 'El registro conserva una referencia histórica que no corresponde a un PDF.';
      return;
    }

    const ruta = `${this.uploadBaseUrl}${rutaSustento.replace(/^\/+/, '')}`;
    this.cargandoDocumento = true;
    this.errorDocumento = '';
    this.http.get(ruta, { responseType: 'blob' })
      .pipe(finalize(() => this.cargandoDocumento = false))
      .subscribe({
        next: (blob) => {
          if (!this.esBlobPdfValido(blob)) {
            this.limpiarVistaDocumento();
            this.errorDocumento = 'El registro conserva una referencia histórica, pero el archivo ya no está disponible.';
            return;
          }
          this.establecerVistaDocumento(blob, rutaSustento);
        },
        error: () => {
          this.limpiarVistaDocumento();
          this.errorDocumento = 'El registro conserva una referencia histórica, pero el archivo ya no está disponible.';
        }
      });
  }

  private esBlobPdfValido(blob: Blob): boolean {
    return blob.size > 0 && (!blob.type || blob.type.toLowerCase().includes('pdf'));
  }

  private establecerVistaDocumento(blob: Blob, nombre: string, archivo: File | null = null): void {
    this.limpiarVistaDocumento();
    const url = URL.createObjectURL(blob);
    this.selectedFile = archivo;
    this.selectedFileUrl = url;
    this.selectedFileSafeUrl = this.sanitizer.bypassSecurityTrustResourceUrl(url);
    this.selectedFileName = nombre;
    this.selectedFileType = 'application/pdf';
  }

  private limpiarVistaDocumento(): void {
    if (this.selectedFileUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(this.selectedFileUrl);
    }
    this.selectedFileUrl = null;
    this.selectedFileSafeUrl = null;
    this.selectedFileName = '';
    this.selectedFileType = '';
  }

  clearFileState(): void {
    this.limpiarVistaDocumento();
    this.selectedFile = null;
  }

  private cancelarCargaDocumento(): void {
    this.cargaDocumentoActual++;
    this.documentoSubscription?.unsubscribe();
    this.documentoSubscription = null;
  }

  private esCargaDocumentoActual(requestId: number): boolean {
    return !this.componenteDestruido && requestId === this.cargaDocumentoActual;
  }

  private obtenerMensajeErrorDocumento(error: { status?: number }): string {
    if (error.status === 404) return 'El documento no fue encontrado.';
    if (error.status === 401 || error.status === 403) return 'No tienes autorización para visualizar el documento.';
    return 'No fue posible cargar el documento PDF.';
  }

  private actualizarVista(accion?: () => void): void {
    if (this.componenteDestruido) return;

    this.ngZone.run(() => {
      accion?.();
      this.cdr.detectChanges();
    });
  }

  removeFile(): void {
    Swal.fire({
      title: '¿Quitar archivo?',
      text: 'El documento seleccionado será removido.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Sí, quitar',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (result.isConfirmed) {
        this.clearFileState();
        this.archivoMarcadoParaEliminar = true;
        this.archivoExistenteId = null;
      }
    });
  }

  isPdf(): boolean {
    return !!this.selectedFileType && this.selectedFileType.includes('pdf');
  }

  descargarDocumentoActual(): void {
    if (this.archivoExistenteId) {
      this.http.get(`${this.apiUrl}/documentos/${this.archivoExistenteId}/descargar`, { responseType: 'blob' }).subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const enlace = document.createElement('a');
          enlace.href = url;
          enlace.download = this.selectedFileName || 'documento.pdf';
          enlace.click();
          URL.revokeObjectURL(url);
        },
        error: () => Swal.fire('Error', 'No se pudo descargar el documento protegido.', 'error')
      });
      return;
    }
    if (this.selectedFileUrl) window.open(this.selectedFileUrl, '_blank', 'noopener');
  }

  // --- Student Search Modal ---
  openStudentSearch(): void {
    this.studentSearchText = '';
    this.studentResults = [];
    this.searchModalOpen = true;
    this.handleStudentSearch();
  }

  closeStudentSearch(): void {
    this.searchModalOpen = false;
  }

  handleStudentSearch(): void {
    this.loadingStudents = true;
    const query = this.studentSearchText.trim();
    this.http.get<any[]>(`${this.apiUrl}/restricciones/buscar-estudiante?q=${query}`).subscribe({
      next: (students) => {
        this.studentResults = students;
        this.loadingStudents = false;
      },
      error: (err) => {
        console.error(err);
        this.loadingStudents = false;
      }
    });
  }

  selectStudent(s: BecarioBusqueda): void {
    this.formIdBecario = s.id_becario;
    this.formCodigo = s.codigo;
    this.formEscuela = s.escuela;
    this.formNombre = s.nombre;
    this.closeStudentSearch();
  }

  // --- Save / Delete logic ---
  saveData(): void {
    if (!this.formIdBecario) {
      Swal.fire('Atención', 'Debe seleccionar un estudiante becario activo.', 'warning');
      return;
    }
    if (!this.formAlimentos.trim() || !this.formInicio || !this.formTermino) {
      Swal.fire('Atención', 'Complete todos los campos obligatorios.', 'warning');
      return;
    }

    if (this.formTermino < this.formInicio) {
      Swal.fire('Atención', 'La fecha de término no puede ser anterior a la fecha de inicio.', 'warning');
      return;
    }

    const formData = new FormData();
    if (this.formId) formData.append('id', String(this.formId));
    formData.append('id_becario', String(this.formIdBecario));
    formData.append('id_tipo_restriccion', String(this.formTipo));
    formData.append('alimentos_restringidos', this.formAlimentos);
    formData.append('fecha_inicio', this.formInicio);
    formData.append('fecha_termino', this.formTermino);

    if (this.selectedFile) {
      formData.append('archivo', this.selectedFile);
    }
    if (this.archivoMarcadoParaEliminar) {
      formData.append('eliminar_archivo_sustento', 'true');
    }

    this.guardando = true;
    this.http.post<RespuestaGuardarRestriccion>(`${this.apiUrl}/restricciones/guardar`, formData)
      .pipe(finalize(() => this.guardando = false))
      .subscribe({
      next: (res) => {
        if (res.success !== true) {
          Swal.fire('Error', 'El servidor respondió sin confirmar el guardado.', 'error');
          return;
        }
        if (res.success === true) {
          this.closeModal();
          this.loadData();
          void Swal.fire('Éxito', 'El expediente médico de restricción ha sido guardado correctamente.', 'success');
          return;
        }
      },
      error: (err) => {
        console.error(err);
        const mensaje = err?.error?.error || err?.error?.message || 'No se pudo guardar la restricción en el servidor.';
        Swal.fire('Error', mensaje, 'error');
        return;
        Swal.fire('Error', 'No se pudo guardar la restricción en el servidor.', 'error');
      }
    });
  }

  private normalizarIdArchivo(valor: number | string | null | undefined): number | null {
    if (valor === null || valor === undefined || valor === '') return null;
    const id = Number(valor);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  }

  deleteItem(id: number): void {
    Swal.fire({
      title: '¿Está seguro de desactivar?',
      text: 'El estudiante dejará de figurar con condición alimentaria especial activa.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Sí, desactivar',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (result.isConfirmed) {
        this.http.post<any>(`${this.apiUrl}/restricciones/eliminar`, { id }).subscribe({
          next: (res) => {
            if (res.success) {
              Swal.fire('Desactivado', 'El registro ha sido inhabilitado.', 'success');
              this.loadData();
            }
          },
          error: (err) => {
            console.error(err);
            Swal.fire('Error', 'No se pudo desactivar el registro.', 'error');
          }
        });
      }
    });
  }
}
