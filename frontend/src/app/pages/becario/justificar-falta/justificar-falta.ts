import { Component, OnInit, OnDestroy, inject, signal, ChangeDetectorRef, HostListener } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators, FormsModule } from '@angular/forms';
import { environment } from '../../../../environments/environment';
import { HttpClient } from '@angular/common/http';
import { 
  JustificacionService, 
  DashboardBecario, 
  JustificacionHistorial, 
  FaltaPendiente 
} from '../../../core/services/justificacion';

@Component({
  selector: 'app-justificar-falta',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule],
  templateUrl: './justificar-falta.html',
  styleUrl: './justificar-falta.scss'
})
export class JustificarFalta implements OnInit, OnDestroy {
  readonly MAX_PDF_SIZE = 3 * 1024 * 1024;
  private readonly justificacionService = inject(JustificacionService);
  private readonly http = inject(HttpClient);
  private readonly fb = inject(FormBuilder);
  private readonly cdr = inject(ChangeDetectorRef);

  @HostListener('document:keydown.escape')
  onEscapePress(): void {
    if (this.showModalRegistro()) {
      this.cerrarModalRegistro();
    }
    if (this.showModalDetalle()) {
      this.cerrarModalDetalle();
    }
  }

  readonly baseUrl = environment.apiUrl.replace(/\/api\/?$/, '');

  // --- ESTADOS REACTIVOS (SIGNALS) ---
  dashboardData = signal<DashboardBecario | null>(null);
  historial = signal<JustificacionHistorial[]>([]);
  faltasPendientes = signal<FaltaPendiente[]>([]);
  detalleSeleccionado = signal<JustificacionHistorial | null>(null);

  filtroEstado = signal<string>('todos');
  isLoading = signal<boolean>(false);
  isSaving = signal<boolean>(false);
  isLoadingDetalle = signal<boolean>(false);

  // --- MODALES Y ALERTAS ---
  showModalRegistro = signal<boolean>(false);
  showModalDetalle = signal<boolean>(false);
  mensajeAccion = signal<{ tipo: 'success' | 'error'; texto: string } | null>(null);

  // --- FORMULARIO Y ARCHIVOS ---
  formJustificacion!: FormGroup;
  archivoFut: File | null = null;
  archivoSustento: File | null = null;
  private readonly blobUrls = new Set<string>();
  nombreFut = signal<string>('');
  nombreSustento = signal<string>('');

  ngOnInit(): void {
    this.initForm();
    this.cargarDatosIniciales();
  }

  ngOnDestroy(): void {
    this.liberarBlobUrls();
  }

  private initForm(): void {
    this.formJustificacion = this.fb.group({
      id_registro_asistencia: ['', [Validators.required]],
      tipo: ['medico', [Validators.required]],
      motivo: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(500)]]
    });
  }

  // --- CARGA DE DATOS ---
  cargarDatosIniciales(): void {
    this.cargarDashboard();
    this.cargarFaltasPendientes();
    this.cargarHistorial();
  }

  cargarDashboard(): void {
    this.justificacionService.getDashboard().subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.dashboardData.set(res.data);
        }
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Error al cargar dashboard:', err)
    });
  }

  cargarFaltasPendientes(): void {
    this.justificacionService.getFaltasPendientes().subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.faltasPendientes.set(res.data);
        }
        this.cdr.detectChanges();
      },
      error: (err) => console.error('Error al cargar faltas pendientes:', err)
    });
  }

  cargarHistorial(): void {
    this.isLoading.set(true);
    this.justificacionService.getHistorial(this.filtroEstado()).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.historial.set(res.data);
        }
        this.isLoading.set(false);
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Error al cargar historial:', err);
        this.isLoading.set(false);
        this.cdr.detectChanges();
      }
    });
  }

  filtrarPorEstado(nuevoEstado: string): void {
    this.filtroEstado.set(nuevoEstado);
    this.cargarHistorial();
  }

  // --- MANEJO DE ARCHIVOS ---
  onFileSelected(event: Event, tipo: 'fut' | 'sustento'): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      const file = input.files[0];
      if (!this.esPdfValido(file)) {
        input.value = '';
        this.mostrarAlerta('error', 'Solo se permiten PDF válidos de máximo 3 MB.');
        return;
      }
      if (tipo === 'fut') {
        this.archivoFut = file;
        this.nombreFut.set(file.name);
      } else {
        this.archivoSustento = file;
        this.nombreSustento.set(file.name);
      }
      this.cdr.detectChanges();
    }
  }

  private esPdfValido(file: File): boolean {
    return file.name.toLowerCase().endsWith('.pdf') &&
      file.type === 'application/pdf' && file.size <= this.MAX_PDF_SIZE;
  }

  abrirDocumento(idArchivo: number | null | undefined, rutaHistorica: string | null | undefined): void {
    if (idArchivo) {
      this.http.get(`${this.baseUrl}/api/documentos/${idArchivo}/ver`, { responseType: 'blob' }).subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          this.blobUrls.add(url);
          window.open(url, '_blank', 'noopener');
        },
        error: () => this.mostrarAlerta('error', 'No fue posible abrir el documento protegido.')
      });
      return;
    }
    if (rutaHistorica) window.open(`${this.baseUrl}${rutaHistorica}`, '_blank', 'noopener');
  }

  descargarDocumento(idArchivo: number | null | undefined, rutaHistorica: string | null | undefined, nombre: string): void {
    if (!idArchivo) {
      if (rutaHistorica) window.open(`${this.baseUrl}${rutaHistorica}`, '_blank', 'noopener');
      return;
    }
    this.http.get(`${this.baseUrl}/api/documentos/${idArchivo}/descargar`, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        this.blobUrls.add(url);
        const enlace = document.createElement('a');
        enlace.href = url;
        enlace.download = nombre || 'documento.pdf';
        enlace.click();
      },
      error: () => this.mostrarAlerta('error', 'No fue posible descargar el documento protegido.')
    });
  }

  private liberarBlobUrls(): void {
    this.blobUrls.forEach((url) => URL.revokeObjectURL(url));
    this.blobUrls.clear();
  }

  // --- ACCIONES DE REGISTRO ---
  guardarJustificacion(): void {
    if (this.formJustificacion.invalid) {
      this.formJustificacion.markAllAsTouched();
      this.mostrarAlerta('error', 'Por favor, completa todos los campos obligatorios.');
      return;
    }

    if (!this.archivoFut) {
      this.mostrarAlerta('error', 'El archivo FUT firmado es obligatorio.');
      return;
    }

    this.isSaving.set(true);
    this.cdr.detectChanges();

    const formData = new FormData();
    formData.append('id_registro_asistencia', this.formJustificacion.get('id_registro_asistencia')?.value);
    formData.append('tipo', this.formJustificacion.get('tipo')?.value);
    formData.append('motivo', this.formJustificacion.get('motivo')?.value);
    formData.append('fut', this.archivoFut);

    if (this.archivoSustento) {
      formData.append('sustento', this.archivoSustento);
    }

    this.justificacionService.registrarJustificacion(formData).subscribe({
      next: (res) => {
        this.isSaving.set(false);
        if (res.success) {
          this.mostrarAlerta('success', res.message || '¡Justificación registrada con éxito!');
          this.cerrarModalRegistro();
          this.cargarDatosIniciales();
        } else {
          this.cdr.detectChanges();
        }
      },
      error: (err) => {
        this.isSaving.set(false);
        this.mostrarAlerta('error', err.error?.message || 'Error al procesar la solicitud.');
        this.cdr.detectChanges();
      }
    });
  }

  // --- MODALES ---
  abrirModalRegistro(): void {
    this.showModalRegistro.set(true);
  }


  abrirModalDetalle(item: JustificacionHistorial): void {
    this.detalleSeleccionado.set(item);
    this.showModalDetalle.set(true);
    this.isLoadingDetalle.set(true);

    this.justificacionService.getDetalle(item.id).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.detalleSeleccionado.set(res.data);
        }
        this.isLoadingDetalle.set(false);
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Error al obtener detalle:', err);
        this.isLoadingDetalle.set(false);
        this.cdr.detectChanges();
      }
    });
  }

// --- CERRAR MODAL REGISTRO ---
  cerrarModalRegistro(): void {
    this.showModalRegistro.set(false);
    this.formJustificacion.reset({ tipo: 'medico' });
    this.archivoFut = null;
    this.archivoSustento = null;
    this.nombreFut.set('');
    this.nombreSustento.set('');
    this.liberarBlobUrls();
    this.cdr.detectChanges();
  }

  // --- CERRAR MODAL DETALLE ---
  cerrarModalDetalle(): void {
    this.showModalDetalle.set(false);
    this.detalleSeleccionado.set(null);
    this.liberarBlobUrls();
    this.cdr.detectChanges();
  }

  // --- MÉTODO AUXILIAR OPCIONAL PARA CERRAR TODOS DE GOLPE ---
  cerrarTodosLosModales(): void {
    if (this.showModalRegistro()) this.cerrarModalRegistro();
    if (this.showModalDetalle()) this.cerrarModalDetalle();
  }

  // --- HELPERS ---
  mostrarAlerta(tipo: 'success' | 'error', texto: string): void {
    this.mensajeAccion.set({ tipo, texto });
    this.cdr.detectChanges();
    setTimeout(() => {
      this.mensajeAccion.set(null);
      this.cdr.detectChanges();
    }, 5000);
  }

  getBadgeClass(estado: string): string {
    switch (estado) {
      case 'pendiente': return 'badge-pendiente';
      case 'aprobada': return 'badge-aprobada';
      case 'rechazada':
      case 'vencida': return 'badge-rechazada';
      default: return 'badge-default';
    }
  }

  getTipoTexto(tipo: string): string {
    const tipos: Record<string, string> = {
      medico: 'Salud / Médico',
      academico: 'Académico',
      familiar: 'Calamidad Familiar',
      representacion_institucional: 'Representación',
      caso_fortuito: 'Caso Fortuito',
      otro: 'Otros'
    };
    return tipos[tipo] || tipo;
  }
}
