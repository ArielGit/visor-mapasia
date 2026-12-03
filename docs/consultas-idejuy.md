# Consultas del visor IDEJuy

Guía semántica para el asistente de consultas. La fuente de verdad para el código es `src/data/queryCatalog.js`; este documento explica cómo usarla.

## Operaciones

- `mostrar_capas`: mostrar una o varias capas sin relación espacial.
- `filtrar_relacion`: una capa objetivo + una capa de referencia.
- `responder`: la pregunta no es una búsqueda de datos.

## Relaciones espaciales

- `dentro_de`: la referencia debe ser `Polygon`/`MultiPolygon`.
- `interseca`: la referencia debe ser `Polygon`/`MultiPolygon`.
- `cerca_de`: acepta cualquier geometría; usa `buffer_metros` en metros. Default global: `queryCatalog.defaults.nearBufferMeters = 2000`.

## Entidades y referencias frecuentes

| Alias | Capa de referencia | Filtro de referencia | Relación default | Buffer default |
|---|---|---|---|---|
| `departamento <nombre>` | `geonode:_38_jujuy_departamentos` | `fna ILIKE '%<nombre>%'` | `dentro_de` | - |
| `corredor bioceánico/CBC` | `geonode:red_vial_cbc` | vacío | `cerca_de` | 2000 m |
| `fibra óptica/traza de fibra` | `geonode:traza_de_fibra_optica` | vacío | `cerca_de` | 2000 m |

## Capas objetivo frecuentes

| Tema | Capa WFS |
|---|---|
| Establecimientos/escuelas | `geonode:establecimientos_educativos_26092025` |
| Edificios de seguridad | `geonode:edificios_de_seguridad` |
| Localidades censales | `geonode:localidades_censales_puntos_jujuy` |
| Departamentos | `geonode:_38_jujuy_departamentos` |
| Traza de fibra óptica | `geonode:traza_de_fibra_optica` |
| CBC corredor bioceánico | `geonode:red_vial_cbc` |
| Salud CAPS | `geonode:efectores_de_salud_caps` |
| Salud CIC | `geonode:efectores_de_salud_cic` |
| Salud NODOS | `geonode:efectores_de_salud_nodos` |
| Salud puestos | `geonode:efectores_de_salud_puestos_de_salud` |

## Salud genérica

- `centros de salud`, `salud pública`, `efectores de salud` sin qualifier → grupo `healthGroups.salud` con las cuatro capas: puestos, CAPS, CIC y NODOS.
- En `mostrar_capas` se cargan las cuatro capas; en `filtrar_relacion` se usa `targets[]` con una referencia compartida y se devuelve un resultado por capa.
- Qualifiers explícitos limitan la consulta a una sola capa: `CAPS`, `CIC`, `NODOS`, `puestos de salud`.

## CQL permitido/prohibido

Permitido dentro de `filtro_cql`/`filtro_referencia`:

- `=`, `<>`, `LIKE`, `ILIKE`, `IN`, `BETWEEN`, `AND`, `OR`, `NOT`, `IS NULL`.

Prohibido dentro de `filtro_cql`:

- `EXISTS`, `INTERSECTS`, `DWITHIN`, `BEYOND`, `WITHIN`, `TOUCHES`, `CROSSES`, `OVERLAPS`, `DISJOINT`, `RELATE`, `BBOX`, `ENVELOPE` y literales de geometría.

Las relaciones espaciales se modelan con `capa_referencia` + `relacion_espacial`, no con CQL espacial.

## Ejemplos

- `mostrame los centros de salud cercanos al corredor bioceanico` → targets salud genérico (puestos, CAPS, CIC, NODOS), referencia `red_vial_cbc`, `cerca_de`, 2000 m.
- `mostrame los CAPS cercanos al corredor bioceanico` → target `efectores_de_salud_caps`, referencia `red_vial_cbc`, `cerca_de`, 2000 m.
- `mostrame los edificios de seguridad cercanos al corredor bioceanico` → target `edificios_de_seguridad`, referencia `red_vial_cbc`, `cerca_de`, 2000 m.
- `mostrame los establecimientos educativos cercanos a la fibra optica` → target educativos, referencia `traza_de_fibra_optica`, `cerca_de`, 2000 m.
- `¿Qué establecimientos educativos están dentro del departamento Humahuaca?` → target educativos, referencia departamentos, `fna ILIKE '%Humahuaca%'`, `dentro_de`.
- `mostrame la traza de fibra óptica y las localidades censales` → `mostrar_capas` con dos capas, sin referencia.
- `mostrame el corredor bioceanico` → `mostrar_capas` con `red_vial_cbc`, sin referencia.

## Mantenimiento

- Cuando falle una consulta real, agregar el alias o patrón al catálogo y un ejemplo aquí.
- Los atributos completos se validan en vivo con `DescribeFeatureType`; no hace falta copiarlos todos al documento.
- Si una consulta pide filtros atributivos (`superficie`, `población`, `primarias`, `secundarias`, `nombre`, `codigo`, etc.), el fast-path determinístico se desactiva y decide Gemini.
