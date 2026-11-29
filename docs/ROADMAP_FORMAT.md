# Formato de `ROADMAP.md`

El estado `paused` conserva `now_task` con `paused_at` y `paused_minutes` (minutos acumulados). `resume` agrega el intervalo pausado a ese total; el tiempo pausado no cuenta como trabajo real. Las tareas abiertas con inicio previsto vencido se proyectan desde ahora o desde el fin de sus dependencias. El visor indica el desplazamiento (`slip`). Los bloqueos dejan la fecha final del proyecto sin estimar hasta resolverse.

El archivo pertenece al proyecto que se está siguiendo. El visor lo lee; el agente lo modifica cuando hay cambios comprobables. `SKILL.md` contiene el protocolo breve para el agente.

## Ejemplo mínimo

```markdown
---
title: Mi proyecto
updated: 2026-09-27 09:00
capacity: 1
version: "0.1"
now_task:
  id: T001
  name: Crear el flujo de acceso
  context: v0.1 · Acceso inicial
  started_at: 2026-09-27 09:00
  expected: 90m
---

## Releases

### v0.1 · Acceso inicial
`2026-09-27 → 2026-09-29` · **active**

| Item | Estado | Progreso | Esfuerzo | Inicio | Fin | Depende |
| --- | --- | --- | --- | --- | --- | --- |
| T001 Crear el flujo de acceso | active | 20% | 2h | 2026-09-27 | 2026-09-27 | — |
| T002 Verificar sesiones | planned | 0% | 1h | 2026-09-28 | 2026-09-29 | T001 |

## Estimaciones

- 2026-09-27 10:00 | T001 | 50m | Se añadió un caso de sesión expirada

## Últimos cambios

- 10:00 | ↻ | T001: ETA revisada por el nuevo caso
```

## Reglas

- Usa encabezados `### v0.1 · Nombre` o `### R1 · Nombre` dentro de `## Releases`. Mantén IDs estables y coloca las versiones en el orden previsto.
- Cada tarea tiene un ID `T001`, `T002`, etc. Los estados admitidos son `planned`, `active`, `blocked`, `risk`, `done` y `cancelled`. Una tarea `done` tiene `100%`; no marques una versión terminada si conserva trabajo abierto.
- `Esfuerzo` admite `45m`, `1.5h`, `2d` o `1w`. `Inicio` y `Fin` admiten `AAAA-MM-DD HH:mm` para intervalos precisos y `AAAA-MM-DD` para planificación a nivel de día; escribe `—` si no hay fecha fija. Las tareas sin fecha pueden recibir barras proyectadas si tienen esfuerzo. Una tarea breve con solo fechas de día se dibuja como bloque aproximado, no como un día completo.
- Dentro de una versión puedes agrupar tareas con subtítulos `#### Nombre` seguidos de su tabla. El timeline los muestra como subgrupos plegables con su propio avance. `add --group "Nombre"` coloca la tarea en ese subgrupo y lo crea si falta.
- `Depende` contiene IDs separados por comas. El orden de las filas representa la secuencia prevista para la proyección.
- `now_task.started_at` y `updated` usan fecha y hora local `AAAA-MM-DD HH:mm`. `now_task.expected` es una duración estimada desde el inicio, por ejemplo `90m`, `01:30` o `2h`.
- Una línea de `## Estimaciones` expresa **tiempo restante** en el momento registrado, seguido de la razón. No reescribas la estimación inicial ni agregues entradas por el solo paso del tiempo. `resume` añade una por su cuenta (razón `resumed`) cuando la pausa ocurrió después de una ETA revisada: registra lo que faltaba al pausar, para que la pausa no cuente como retraso.
- Puedes añadir una columna `Real` con la duración de tareas terminadas. El visor la usa para ajustar las proyecciones siguientes.
- Las fechas y ETA calculadas son orientativas. Los porcentajes, tareas terminadas y pruebas registradas deben corresponder a trabajo verificable.

La proyección coloca cada tarea abierta cuando terminan sus dependencias y hay un carril libre (`capacity` carriles en paralelo), en el orden de las filas. Trabaja en tiempo continuo: no aplica horario laboral, fines de semana ni disponibilidad personal. Úsala para comparar el orden y el tamaño del trabajo pendiente, y pide al agente una revisión explícita cuando cambie el alcance o una entrega importante.

El archivo [VOIDFRONT.md](../examples/VOIDFRONT.md) es una demo ficticia de mayor tamaño. No lo copies como plan de otro proyecto.

## Capturas

Clave opcional del frontmatter: `shots_max_mb` (por defecto `150`), tope de espacio de `.roadmap/shots/`. Al superarlo se borran primero las capturas intermedias de las tareas `done` más antiguas.
