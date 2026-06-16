# Mi Kiosco Local - Documentacion General

## 1. Resumen

Este proyecto es un sistema POS local para kiosco construido con:

- Backend: FastAPI + SQLAlchemy Async + SQLite
- Frontend: React + TypeScript + Vite
- App de escritorio: PyInstaller + pywebview
- Instalador Windows: Inno Setup

El sistema esta pensado para uso local en Windows y ya puede empaquetarse como `.exe`.

---

## 2. Estructura del Proyecto

```text
POS/
|-- backend/
|   |-- app/
|   |   |-- main.py
|   |   |-- crud.py
|   |   |-- database.py
|   |   |-- models.py
|   |   `-- schemas.py
|   |-- kiosco.py
|   |-- build_exe.py
|   |-- requirements.txt
|   |-- run.py
|   `-- seed.py
|-- frontend/
|   |-- src/
|   |   `-- App.tsx
|   |-- package.json
`-- README.md
```

---

## 3. Funcionalidades Actuales

- Login por DNI y PIN
- Gestion de usuarios
- Gestion de categorias
- Gestion de productos
- Carga y uso de imagenes de productos
- Apertura y cierre de caja
- Movimientos de caja
- Registro de ventas
- Reporte de caja
- Exportacion de archivos
- Empaquetado a `.exe`
- Instalador para Windows

---

## 4. Arquitectura Actual

### Backend

Archivo principal: `backend/app/main.py`

Responsabilidades:

- autenticacion
- middleware de seguridad
- endpoints REST
- exportacion de archivos
- proxy de imagenes
- sembrado inicial de base de datos

Base de datos:

- SQLite con `aiosqlite`
- SQLAlchemy Async
- ruta robusta para `.exe`

Archivo clave:

- `backend/app/database.py`

Cuando corre como `.exe`, la base se guarda en una carpeta de datos de Windows tipo:

- `%APPDATA%\KioscoPro\kiosco.db`

### Frontend

Archivo principal:

- `frontend/src/App.tsx`

Tecnologias:

- React 18
- TypeScript
- Vite
- Tailwind CSS
- Framer Motion

### App de Escritorio

Archivo principal:

- `backend/kiosco.py`

Funcion:

- levanta FastAPI local
- detecta un puerto libre
- espera a que el backend responda
- abre una ventana nativa con `pywebview`
- oculta la consola negra en Windows

---

## 5. Como Ejecutar en Desarrollo

### Frontend

Desde `frontend/`:

```bash
npm install
npm run dev
```

### Backend

Desde `backend/`:

```bash
py -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### URLs utiles

- Frontend dev: `http://127.0.0.1:5173`
- Backend: `http://127.0.0.1:8000`
- OpenAPI: `http://127.0.0.1:8000/docs`

---

## 6. Como Generar el EXE

### 1. Compilar frontend

Desde `frontend/`:

```bash
npm install
npm run build
```

### 2. Generar ejecutable

Desde `backend/`:

```bash
py build_exe.py
```

Salida esperada:

- `backend/dist/KioscoPro.exe`

Notas:

- `build_exe.py` usa `PyInstaller`
- el frontend compilado se incluye dentro del `.exe`
- el ejecutable corre en modo ventana, sin consola negra

---

## 8. Notas Finales

El proyecto está listo para ser desplegado en un entorno local o subido a un repositorio para control de versiones. Se han eliminado los archivos temporales y de base de datos local para mantener el repositorio limpio.


---

## 10. Seguridad y Estabilidad

Ya existe:

- token JWT
- expiracion de sesion
- bloqueo por intentos fallidos de login
- control de sesion activa
- control de caja por usuario
- puertos dinamicos para evitar choques
- ruta segura para base de datos del `.exe`

Recomendado antes de uso comercial:

- cambiar `POS_SECRET_KEY`
- controlar mejor errores de integridad en base de datos
- registrar logs funcionales y logs de errores
- agregar backup automatico de base de datos
- agregar auditoria de acciones criticas
- firmar digitalmente el `.exe`
- probar cierre de caja, anulaciones y permisos con mas carga

---

## 11. Exportaciones

Actualmente el backend guarda exportaciones en:

- `Downloads` del usuario si existe
- si no existe, usa carpeta interna `exports`

El frontend ya fue ajustado para que el usuario pueda elegir donde guardar archivos Excel cuando el navegador lo permita.

---

## 12. Imagenes de Productos

Las imagenes se sirven desde:

- `/static/products/...`

Tambien existe:

- `/image-proxy`

Este endpoint ayuda cuando una imagen externa es bloqueada por el navegador.

---

## 13. Se Puede Convertir a Android?

Si, pero no directo como esta hoy.

### Respuesta corta

Si se puede llevar a Android, pero la arquitectura actual esta optimizada para Windows de escritorio, no para una app Android nativa.

### Lo que hay hoy

La app actual depende de:

- Python backend local
- FastAPI local
- SQLite local
- pywebview
- empaquetado `.exe` para Windows

Eso no se convierte automaticamente a APK.

### Caminos posibles

#### Opcion 1: PWA

La mas rapida y barata.

Idea:

- mantener el frontend React
- volverlo instalable como app web
- consumir backend desde red local o servidor remoto

Ventajas:

- poco trabajo
- sirve en Android y tambien en PC
- no requiere reescribir todo

Desventajas:

- no es una app Android nativa real
- depende mas del navegador

#### Opcion 2: Android con Capacitor

La mejor opcion si quieres conservar gran parte del frontend actual.

Idea:

- usar el frontend React actual
- empaquetarlo con Capacitor
- mover el backend fuera del telefono, o rehacer la logica local en JS/TS

Ventajas:

- aprovecha bastante del frontend actual
- genera APK instalable
- se ve como app movil real

Desventajas:

- el backend Python local no pasa limpio a Android
- hay que redisenar acceso a base de datos y APIs

#### Opcion 3: Reescritura movil real

La opcion mas fuerte a largo plazo.

Idea:

- rehacer la app en React Native, Flutter o Kotlin
- conectar a un backend remoto o local diferente

Ventajas:

- mejor experiencia movil
- mejor base para publicar en Play Store

Desventajas:

- mas tiempo
- mas costo
- casi seguro implica reescribir bastante

### Recomendacion real

Si quieres Android sin gastar demasiado:

1. primero dejar estable la version Windows
2. luego convertir el frontend a una PWA o usar Capacitor
3. mover el backend a una API de red o nube

Para este proyecto, la mejor ruta practica es:

- corto plazo: Windows `.exe` + instalador
- mediano plazo: PWA
- despues: Android con Capacitor o React Native

---

## 14. Recomendaciones para Venta Comercial

Antes de vender:

- cerrar bugs de validacion
- agregar backups
- agregar auditoria
- mejorar permisos por rol
- probar anulaciones
- probar cierre de caja
- firmar digitalmente el instalador y el `.exe`
- definir actualizaciones
- preparar soporte y recuperacion de datos

---

## 15. Siguientes Mejoras Recomendadas

- reportes mas completos
- historial de caja
- anulacion de ventas con auditoria
- dashboard de ventas
- clientes frecuentes
- lector de codigo de barras
- impresion termica
- backup automatico
- sincronizacion a nube
- modo multiusuario por red local

---

## 16. Archivos Mas Importantes

- Backend principal: `backend/app/main.py`
- Logica de negocio: `backend/app/crud.py`
- Base de datos: `backend/app/database.py`
- Modelos: `backend/app/models.py`
- Esquemas: `backend/app/schemas.py`
- Lanzador desktop: `backend/kiosco.py`
- Build del exe: `backend/build_exe.py`
- Instalador: `electron/inno_setup_script.iss`
- Frontend principal: `frontend/src/App.tsx`

---

## 17. Conclusiones

Este proyecto ya funciona bien como POS local para Windows y ya tiene base suficiente para uso comercial controlado.

No esta listo para Android con un clic, pero si puede evolucionar a Android con una estrategia correcta.

La ruta mas recomendable es:

1. estabilizar la version comercial Windows
2. cerrar bugs de validacion
3. mejorar respaldo y auditoria
4. despues sacar una version movil basada en React + API

