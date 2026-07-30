import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { LOCALE_ID } from '@angular/core';
import {
  provideHttpClient,
  withInterceptors
} from '@angular/common/http';

import localeEs from '@angular/common/locales/es';
import { registerLocaleData } from '@angular/common';

registerLocaleData(localeEs);

import { provideRouter } from '@angular/router';

import { routes } from './app.routes';

import { tokenInterceptor } from './core/interceptors/token-interceptor';

export const appConfig: ApplicationConfig = {

  providers: [

    provideBrowserGlobalErrorListeners(),

    provideRouter(routes),

        provideHttpClient(withInterceptors([tokenInterceptor])

    ),
      {
    provide: LOCALE_ID,
    useValue: 'es-ES'
  }

  ]

};