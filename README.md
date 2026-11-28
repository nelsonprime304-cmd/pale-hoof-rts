# PALE HOOF: LAST QUARANTINE

> **RTS asimétrico Tower vs Tower en Pixel Art HD gótico y sangriento (estilo *Blasphemous* / *Carrion*, cero neón) ambientado en un universo *My Little Pony Infection AU*: Ponis Sanos del Refugio vs Plaga Infectada a lo largo de tres biomas vivos.**

---

## Características principales

- **Mapa panorámico 2.5D de 3 Biomas Vivos (`3600px` con profundidad Z y capa aérea para Pegasos)**:
  1. **El Refugio (Oeste)**: bastión fortificado, Búnker Seguro con puerta blindada animada, fogatas, mesas de raciones y **12 ponis civiles de fondo** comiendo, charlando y cargando cajas de almacenamiento (*generan los Suministros del Refugio*). Si los infectados se acercan al perímetro o suena la campana, sueltan las cajas y **huyen despavoridos al Búnker**.
  2. **El Desierto Neutral (Centro)**: mesetas ocres, osarios, carretas rotas, **4 Vetas de Cristal Ámbar** (minables por Zapadores Sanos o corruptibles en conductos de Esporas por Tejedores Infectados), nodos de torres y **fauna neutral viva** (*Escarabajos de Ceniza*, *Escorpiones de Ámbar* territoriales y *Buitres Carroñeros* que bajan a devorar cadáveres).
  3. **Zona Infectada · El Nido (Este)**: ruinas góticas invadidas por zarcillos carnosos y el **Corazón del Nido**. Los infectados tranquilos en su propio bioma actúan de forma engañosamente **inofensiva** (*chocan la frente contra muros en ruinas, hacen payasadas y curiosean huesos*), hasta que detectan presa, disparos o cae la **Luna de Sangre** y se transforman en depredadores letales.
- **Asimetría total + 3 Modos de Juego**:
  - **Jugar como Ponis Sanos (8 clases incl. 2 Héroes Ápex + 5 Torres + 3 Habilidades)**: Zapador Minero, Guardia de Barricada, Ballestero (con *kiting* automático), Lancero Pegaso (ataques en picada aérea), Médico de Campaña (cura, purga virus e incinera cadáveres), Purificador Arcano, **Capitana del Alba** y **Arcanista de la Corona**.
  - **Jugar como Plaga Infectada Estadios II–V (8 clases incl. 2 Ápex + 5 Estructuras Orgánicas + 3 Habilidades)**: Errático, Tejedor de Esporas, Acechador Alado, Hinchado Reventador (estalla al morir en virus y vísceras), Desgarrador Cuerno-Roto, Aullador de Histeria, **La Reina Polilla** y **Paciente Cero: Coloso Quimérico**.
  - **Modo Espectador IA vs IA**: ambos comandantes estratégicos juegan una partida completa mientras inspeccionas cualquier poni en tiempo real.
- **Contagio Real en Vivo, Moral y Cuarentena**:
  - Los ponis sanos mordidos o expuestos acumulan **Carga Viral (`0–100%`)** con síntomas visibles (tos con partículas oscuras, venas negras, temblor). Si no los purga un Médico/Puesto Médico —o si no ordenas el **Sacrificio de Cuarentena (`X`)**— **mutan en vivo** en pleno frente o dentro del Refugio.
  - Los cadáveres sin incinerar sobre el micelio o bajo lluvia de esporas pueden **reanimarse** o ser devorados por infectados para extraer Biomasa.
- **Pixel Art HD Gótico + Iluminación Nocturna Bayer 4×4 + Audio Espacial**:
  - Buffer interno nítido `640×360` escalado sin suavizado (*nearest-neighbor*) con contornos de tinta 1px, zoom entero `1×/2×`, ciclo **Día / Luna de Sangre**, tormentas de arena y lluvia de esporas.
  - Motor de audio procedural **Web Audio API** que mezcla dinámicamente el ambiente del bioma enfocado por la cámara, banda sonora gótica adaptativa y efectos viscerales estereofónicos.

---

## Controles RTS de PC

- **Cámara**: `WASD` / `← →` / arrastre con botón central / clic o arrastre sobre el **Minimapa panorámico** · `F1` Refugio · `F2` Desierto · `F3` Nido · Rueda o `Z` Zoom `1×/2×`.
- **Selección y Órdenes**: `Clic Izq` seleccionar o inspeccionar cualquier poni, civil, criatura, veta o nodo · `Arrastre Izq` selección por caja · `Clic Der` mover / fuego concentrado / colocar Baliza de Feromona (Infectados).
- **Gestión Táctica**: `Espacio` **Pausa Táctica** (puedes inspeccionar, construir y dar órdenes pausado) · `[` / `]` Velocidad (`1× / 1.5× / 2×`) · `1–8` Reclutar unidades (o `1–5` construir torres cuando hay un Nodo seleccionado) · `Q / W / E` Habilidades de Comandante · `X` Sacrificio de Cuarentena · `ESC` Menú / Cancelar.

---

## Ejecutar y construir

```bash
npm install
npm run dev          # Servidor de desarrollo (http://127.0.0.1:5175)
npm test             # Suite Vitest de simulación RTS
npm run typecheck    # Verificación estricta de TypeScript
npm run build        # Compilación de producción (dist/)
npm run build:single # Archivo HTML autocontenido portable (dist-single/index.html)
```
