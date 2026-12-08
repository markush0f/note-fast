# Asistente con Ollama y proveedores en la nube

El panel **Asistente** de las versiones web y de escritorio puede conversar con modelos instalados en Ollama. Incluye selector de modelo, historial en memoria, nueva conversación, reintento y cancelación. Enter envía; Mayús+Enter inserta un salto de línea.

El chat comparte automáticamente con Ollama el texto de la **página actual** para que pueda preparar propuestas cuando le pidas explícitamente redactarla o cambiarla. No puede buscar otras páginas, cuadernos ni adjuntos. Una propuesta de añadir/reemplazar texto se muestra en el chat y solo se aplica al pulsar **Aplicar propuesta**; puedes descartarla. Si la página cambió desde que se generó la propuesta, no se aplica. El texto propuesto se trata como texto plano y se escapa antes de insertarlo, nunca como HTML ejecutable. Aún no se editan los bloques de hoja de cálculo incrustados. El historial no se guarda en PostgreSQL ni en el navegador: desaparece al recargar o cerrar sesión, pero se conserva al ocultar el panel. Las respuestas se muestran completas al terminar la generación, no token a token.

## Preparar Ollama

1. Instala [Ollama](https://ollama.com/download) y arráncalo. En Windows puede estar ejecutándose desde la bandeja del sistema; si no utilizas la aplicación, ejecuta `ollama serve`.
2. Descarga un modelo de texto adecuado a la memoria disponible, por ejemplo:

   ```sh
   ollama pull llama3.2
   ollama list
   ```

3. Comprueba que `http://127.0.0.1:11434/api/tags` devuelve una lista de modelos.

Usa modelos descargados **locales**, no variantes cloud. Para impedir también que Ollama use sus funciones de nube, configura `OLLAMA_NO_CLOUD=1` en el entorno de **Ollama** y reinícialo. Esta variable no corresponde al backend de IraNotes. La primera descarga necesita Internet; conversar con un modelo local ya descargado no requiere un proveedor externo.

## IraNotes con Docker Compose

El backend utiliza por defecto:

```text
OLLAMA_BASE_URL=http://host.docker.internal:11434
```

`host.docker.internal` se refiere al equipo que ejecuta Docker, no al dispositivo que abre el navegador. Compose añade la resolución `host-gateway` para Linux. Para aplicar esta configuración a un contenedor ya creado:

```sh
docker compose up --build -d
```

Si el contenedor no puede acceder a Ollama porque este solo escucha en loopback, configura `OLLAMA_HOST=0.0.0.0:11434` en el entorno de Ollama y reinícialo. En Windows: cierra Ollama desde la bandeja, añade la variable en las variables de entorno de tu usuario y vuelve a abrir Ollama. En Linux con systemd configura la variable en el servicio.

**No publiques el puerto 11434 en Internet.** Ollama local no exige autenticación. Al escuchar en `0.0.0.0`, limita el acceso con el cortafuegos a tu equipo/red de Docker; también puedes usar una interfaz más restringida que sea accesible desde el contenedor. No hace falta configurar `OLLAMA_ORIGINS`: el navegador habla con IraNotes y solo el backend habla con Ollama.

Para usar otro servidor local, añade en el `.env` de la **raíz** (Compose no lee `server/.env`):

```dotenv
OLLAMA_BASE_URL=http://mi-servidor-local:11434
```

Después recrea el backend con `docker compose up -d backend`. La URL debe ser un origen HTTP(S), sin `/api`, rutas, credenciales ni parámetros. Ollama no se instala ni descarga modelos automáticamente desde IraNotes.

## IraNotes sin contenedores

En `server/.env`:

```dotenv
OLLAMA_BASE_URL=http://127.0.0.1:11434
```

Arranca o reinicia el backend (`bun run server:dev`) y el frontend (`bun run dev`). Abre sesión en IraNotes. Desde la app de escritorio, usa la dirección del backend en **Configuración del servidor**.

## Activar proveedores en la nube

Configura cada proveedor que quieras ofrecer en el `.env` de la raíz para Docker Compose o en `server/.env` si ejecutas el backend directamente.

| Proveedor | Clave de API | Identificadores de modelos (separados por comas) |
| --- | --- | --- |
| OpenAI | `OPENAI_API_KEY` | `OPENAI_MODELS` |
| Anthropic | `ANTHROPIC_API_KEY` | `ANTHROPIC_MODELS` |
| Google Gemini | `GOOGLE_GENERATIVE_AI_API_KEY` | `GEMINI_MODELS` |

Para activar un proveedor, añade su clave y los identificadores de los modelos de chat habilitados en tu cuenta que admitan salida estructurada. Las claves y los modelos se configuran para toda la instancia. Las cuentas autenticadas comparten el acceso a los modelos configurados y el consumo se factura a las claves del backend.

Después, en Compose, ejecuta `docker compose up -d --build backend`. Si ejecutas Bun directamente, reinicia el backend. El selector agrupa los modelos por proveedor. El modo local sigue disponible cuando Ollama está conectado.

Si eliges un modelo en la nube, el proveedor recibe los mensajes del chat. Para enviar también el título y el contenido de la página abierta, marca **Incluir la página actual al enviar**. Cambiar de proveedor inicia una conversación nueva. Si falla el proveedor elegido, el chat muestra el error.

## Usar tu plan de ChatGPT

En la web local, abre IraNotes en `http://127.0.0.1:1420`. Desde el ejecutable, inicia sesión con el backend local en `http://127.0.0.1:3000`. Después entra en **Ajustes → ChatGPT → Continuar con ChatGPT**. Autoriza el uso del plan en el navegador y vuelve a IraNotes. En el Asistente, elige un modelo del grupo **ChatGPT · mi plan**. El selector muestra **GPT-6 Luna** y **GPT-6.2 Sol** según la disponibilidad en la cuenta vinculada. El acceso depende de la cuenta, el plan y el espacio de trabajo que elijas.

Si actualizas una instalación existente, ejecuta las migraciones para crear la tabla de conexiones. Con Compose puedes ejecutar `docker compose up -d --build`; si ejecutas el backend directamente, usa `bun run server:migrate` antes de reiniciarlo.

Ajustes permite volver a autorizar o desconectar la cuenta. Las credenciales OAuth se cifran en PostgreSQL con una clave derivada del secreto del backend y se vinculan a tu cuenta de IraNotes. Mantén el mismo `BETTER_AUTH_SECRET` entre reinicios. La conexión requiere un backend local en modo de desarrollo. Para el ejecutable, incluye los orígenes de Tauri en `APP_ORIGINS` como en Docker Compose. [Flujo oficial de OpenAI](https://developers.openai.com/siwc/token-sharing-open-source)

## Usar el chat

1. Inicia sesión y abre **Asistente**.
2. Elige un modelo; **Actualizar modelos** vuelve a consultar el catálogo del backend y los modelos instalados en Ollama.
3. Escribe y envía el mensaje. La primera respuesta puede tardar mientras se carga el modelo.
4. **Detener** cancela la petición y recupera el borrador. Una respuesta fallida también recupera el borrador para reenviarlo sin duplicar el mensaje.
5. **Nueva conversación** borra el historial de este panel.

El modelo puede equivocarse. Las respuestas y propuestas se muestran como texto, sin ejecutar HTML ni acciones.

## Límites y problemas frecuentes

- **No se puede conectar:** verifica Ollama, la URL del backend y el acceso desde Docker. `localhost` dentro del contenedor no es tu equipo.
- **Sin modelos:** ejecuta `ollama pull llama3.2` en el servidor Ollama y actualiza la lista.
- **Modelo no instalado:** puede haberse eliminado después de cargar la lista. Actualízala.
- **Respuesta lenta:** carga previamente el modelo o usa uno más pequeño. Cada generación tiene un tiempo máximo de 180 segundos y una salida máxima de 2048 tokens; el proxy Nginx incluido espera hasta 210 segundos. Ajusta también los proxies externos si los utilizas.
- Se admite una generación simultánea por cuenta y hasta cuatro por proceso de backend. Máximo 20 mensajes enviados por petición (10 turnos), 16 000 caracteres por mensaje y 64 000 caracteres acumulados. Inicia una conversación nueva si alcanzas el límite.
- La API exige sesión y `X-Notebook-User` coincidente. POST exige un `Origin` autorizado, igual que el resto de mutaciones. El cliente no puede elegir la URL de destino ni proporcionar herramientas o instrucciones de sistema.
- Un backend desplegado en otra máquina no puede acceder al Ollama de tu portátil mediante `127.0.0.1`: la dirección se resuelve desde el backend. Esta configuración está pensada para IraNotes y Ollama ejecutados en el mismo equipo o en una red local de confianza.

Referencia: [API de chat](https://docs.ollama.com/api/chat), [modelos instalados](https://docs.ollama.com/api/tags) y [configuración de Ollama](https://docs.ollama.com/faq).
