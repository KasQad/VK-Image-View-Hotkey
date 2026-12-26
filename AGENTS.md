# AGENTS.md — заметки для ИИ-агентов

Tampermonkey-скрипт для VK: сохранение фото и открытие оригинала в новой вкладке.

## ПРАВИЛА КОДА (обязательно)
- В JS только прямые кавычки: ' и ". Запрещены косые/обратные кавычки (backticks), шаблонные строки, «ёлочки»/лапки в коде.
- Строки собирать конкатенацией через +, без шаблонных литералов.
- Исходник живёт в ОДНОМ файле `vk-image-view-hotkey.user.js` (v1.11.5, ранее `VK Image View Hotkey.txt`). Править его на месте; версионные копии не создавать.
- Репозиторий: https://github.com/KasQad/VK-Image-View-Hotkey (ветка main). В шапке @updateURL/@downloadURL на raw main этого файла — Tampermonkey автоматически подтягивает обновления; для обновления достаточно поднять @version и запушить. Установка пользователем: либо вставить файл в TM вручную, либо открыть raw-URL .user.js (TM покажет экран установки).
- Версия фиксируется только в шапке @version.
- Логи: в скрипте остался только logErr() (console.error с префиксом [VK-Hotkey]) — обычные log() удалены в v1.11.8 по просьбе пользователя, консоль молчит при нормальной работе. При отладке можно временно добавлять логи, но в релиз не оставлять.
- Легенда «теория» = read-only; «сделай/делай» = реализовывать.

## АРХИТЕКТУРА (v1.11.9)
- Шапка: @match vk.com и vk.ru, @grant GM_openInTab, GM_download, @homepageURL/@supportURL/@updateURL/@downloadURL (GitHub raw).
- Константы TOAST_* (показ/удержание/скрытие), showToast(msg, duration).
- SEL_VIEWER = '[data-photo-viewer-current="photo"]' — открыт ли просмотрщик и контейнер текущего фото.
- SEL_DIALOG = '[role="dialog"][aria-modal="true"], [role="dialog"]' — корень модалки (getViewerRoot).
- getOriginalPhotoUrl(): async. Кэш cachedOriginal {key: img.src, url}. Порядок: кэш → fetchOriginalFromMenu() (hover) → buildUpgradedUrl(src) + probeImage() → фолбэк img.src.
- buildUpgradedUrl(src): берёт as=WxH,WxH,... (макс. по площади) и подставляет cs=<maxW>x0 (заменяет существующий cs= или добавляет &cs=). probeImage(url): new Image() onload/onerror/таймаут 3с — проверяет, что URL грузится (без CORS). Идея: src бывает ig1-файлом с cs=1080x0 при as до 2560x1920 → тот же файл с cs=2560x0 = полный размер. Работает, когда файл один; если у оригинала другой id (ig2-превью vs ig1-оригинал) — нужен href из меню.
- fetchOriginalFromMenu(): fireHoverSequence(moreBtn) → поллинг 80×25мс findOriginalMenuItem() (a[href]/[role=menuitem]/[role=option]/button с textContent.trim() === «Открыть оригинал», вне SEL_VIEWER) → item.href / вложенный a / data-href → closeMoreMenu(moreBtn). С v1.11.8 обычные логи убраны; logErr только на ошибках: кнопка не найдена, сбой событий, пункт не найден за 2000мс, у пункта нет ссылки (с outerHTML), фолбэк на src.
- ЭТО НЕ КЛИК: меню «Ещё» у VK открывается на НАВЕДЕНИЕ (hover), синтетический click()/полная мышь-серия aria-expanded не меняют (проверено логами 1.10.2/1.10.3). Эмулировать hover: fireHoverSequence (pointerover, pointerenter, mouseover, mouseenter, pointermove, mousemove с координатами центра кнопки). Закрытие — fireHoverAway (pointerout/leave, mouseout/leave + move на body) и Escape-фолбэк.
- ПЕСОЧНИЦА TM: в init PointerEvent/MouseEvent НЕ передавать view: window — window в sandbox это прокси, конструктор бросает "Failed to convert value to 'Window'", событие не создаётся (ловили в 1.10.6/1.10.5). Без view всё создаётся. Ещё одна причина задержки 2-3с: при падении событий шёл полный поллинг 40×50мс — теперь fireHoverSequence возвращает ok и при ошибке поллинг пропускается.
- ОТКАЧЕНО (v1.11 план Б): перехват реального клика по «Ещё» + GM_openInTab — пользователь отверг, не возвращать без просьбы.
- openPhotoInNewTab() и downloadPhoto() — async (await getOriginalPhotoUrl()).
- Кэшируется только оригинал, ключом служит текущий img.src: перелистывание фото в SPA-вьюере меняет src → кэш сам инвалидируется (URL с ресайзом по-прежнему вычисляется в момент действия).
- downloadPhoto(): имя vk_<префикс до 12 симв.>_<H_M__DD_MM_YYYY>.<ext>, GM_download saveAs:false, тосты. Скачивает тот же URL, что и openPhotoInNewTab — оригинал из меню (cs=2560x0), при недоступности меню фолбэк на src.
- openPhotoInNewTab(): GM_openInTab(link, true).
- findMoreButton(): button, у которой span[title] == «Ещё» (или textContent == «Ещё»), вне SEL_VIEWER, в пределах диалога.
- removeMoreButton(): удаляет обёртку кнопки «Ещё» (если в ней один child) иначе саму кнопку. Вызов управляется флагом REMOVE_MORE_BUTTON (сейчас false).
- hideMoreButton() удалена в v1.11.6: кнопка «Ещё» снова видима (removal не делаем; REMOVE_MORE_BUTTON=false). Если понадобится спрятать — opacity 0 + pointerEvents none на кнопке и сжать обёртку до width/minWidth 0 + overflow hidden, но проверить, что hover-меню всё ещё открывается.
- getLinkStyle(group): computed color/fontSize/fontFamily/fontWeight с соседней button span[title] («Поделиться») — авто-подгонка под тему (тёмная/светлая).
- addLinks(): группа кнопок = parent[parent[кнопка «Ещё»]]; ранний выход: если .my-save-link уже есть в документе — сразу return (v1.11.9, до поиска «Ещё»); Цвет ссылок принудительно синий #5181b8 (поверх getLinkStyle). Вставляет Save (.my-save-link) с marginLeft:auto (прижатие к правому краю) и Open (.my-open-link); разделителей нет (убраны в v1.11.6); если группа не flex — ставит display:flex/alignItems:center; скруглённая подложка: padding 4px 10px, border-radius 8px, background rgba(109,127,150,0.14), hover 0.24; оба на click(button 0) и auxclick(button 1).
- onPhotoViewOpened(): addLinks(); (renameAlbum удалена в v1.11.7 — название альбома больше не трогаем). Любые DOM-правки из наблюдателя делать идемпотентно: запись в observer callback без проверки «текст отличается» в v1.8 давала бесконечный цикл раз в 200мс — не повторять.
- setupObserver(): MutationObserver на body (childList+subtree), дебаунс 200мс; срабатывает только когда isViewerOpen().
- init(): вызывается на load или сразу, если readyState==='complete'; без setTimeout — сразу isViewerOpen→onPhotoViewOpened, затем observer.
- keydown: только Q (81). Ctrl+Q = скачать, Shift+Q = открыть. Игнорировать при фокусе в contenteditable / input[type=text] / textarea.

## ЛОВУШКИ / ВАЖНО
- Классы VKUI хэшированные и меняются между сборками (_6eU8uS, ZjZOwx, KZwoBh, PhotoViewerModal__frame--EO4Ry). Опираться ТОЛЬКО на: data-* атрибуты, role/aria-*, title на span, тексты, href-префиксы. Хэш-классы — не использовать.
- Старые селекторы v1.8 (#pv_photo, .pv_bottom_actions, .pv_more_acts, a.pv_more_act_item, button.pv_actions_more, .pv_album_name) в новой вёрстке ОТСУТСТВУЮТ — не возвращать.
- Пункт меню «Открыть оригинал» рендерится только после НАВЕДЕНИЯ на «Ещё» — в DOM его нет, поэтому его и приходится открывать программно (v1.10+). Кнопку «Ещё» удалять из DOM нельзя при включённом получении оригинала из меню (REMOVE_MORE_BUTTON должен оставаться false; сейчас её только скрывает hideMoreButton).
- Оригинал НЕ вычисляется из src: у него другой id файла и свой подписанный u-токен (напр. src .../S-B2XN...jpg?as=...&cs=640x0&u=ie0R... vs оригинал .../6KclUJ...jpg?...&cs=1080x0&u=y4aP...). Срез query даёт 404. Источник истины — href пункта «Открыть оригинал»; фолбэк — img.src как есть (с query, иначе 404).
- ПОДТВЕРЖДЕНО (v1.10.1): пункт «Открыть оригинал» в меню «Ещё» — это `<a href>` с готовым оригиналом (домен sun9-*.vkuserphoto.ru, путь /s/v1/ig1/..., cs=ширина оригинала, напр. cs=2560x0). fetchOriginalFromMenu читает именно item.href. Ветки с button/data-href — запасные.
- Отладка меню: попап не инспектируется в Elements (закрывается на blur) — использовать временный дампер в скрипте (поллинг DOM + outerHTML цепочки предков в консоль) или Rendering → Emulate a focused page. После снятия разметки дампер удалять.
- Кнопка «Ещё»: button[aria-expanded="false"] + span[title="Ещё"]; удаляем её обёртку-див (не саму кнопку), иначе остаётся пустой спейс.
- Соседние кнопки панели («Поделиться», «Сохранить к себе») — тоже button + span[title]; можно использовать как донор стиля.
- Комментарий — div[contenteditable="true"] (role=textbox): хоткеи игнорировать и при isContentEditable.
- Любые DOM-правки из обработчика наблюдателя делать идемпотентно (иначе mutation → observer → запись → бесконечный цикл раз в 200мс).
- img берём по img[alt="Фотография"][src], фолбэк img[src] (в контейнере фото бывают аватары/чужие img).
- Средняя кнопка мыши шлёт auxclick, а не click — оба обработчика обязательны.
- Скрипт тестируется в установленной копии Tampermonkey: правка файла в репо НЕ применяется, пока не вставлена новая версия в TM (или не подтянута автообновлением после пуша в main).
- toast z-index 999999, pointer-events none; старый .my-toast удаляется перед новым.

## КАК ПОЛУЧАЕТСЯ МЕНЮ (главное, что легко забыть)
1. findMoreButton() находит button «Ещё» (span[title="Ещё"]) вне SEL_VIEWER, в диалоге.
2. fireHoverSequence(moreBtn) шлёт синтетические pointerover/pointerenter/mouseover/mouseenter/pointermove/mousemove (координаты центра rect). Только так меню открывается: click()/mousedown не работают (проверено).
3. Поллинг 40×50 мс: findOriginalMenuItem() ищет в document элемент (a[href] / [role=menuitem] / [role=option] / button) с textContent.trim() === 'Открыть оригинал', вне SEL_VIEWER. Реально находится за ~100 мс (i=2).
4. Берётся item.href (пункт — <a> с оригиналом: sun9-*.vkuserphoto.ru/s/v1/ig1/..., cs=2560x0); запасные ветки — вложенный a[href], data-href.
5. closeMoreMenu: fireHoverAway + Escape (меню может остаться открытым визуально — не критично, закрывается реальным движением мыши).
6. Результат кэшируется в cachedOriginal по ключу img.src.
Если меню не открылось / не нашлось — фолбэк: buildUpgradedUrl(src)+probeImage (cs=max из as=), затем — img.src как есть. Лог «ФОЛБЭК на src» = фолбэк сработал, оригинал не получен.

## ПОЧИНКА, ЕСЛИ СЛОМАЛОСЬ (порядок действий)
1. Попросить у пользователя консоль с префиксом [VK-Hotkey] (он вставляет скрипт в TM и копирует лог из DevTools после Shift+Q/Ctrl+Q). С v1.11.8 в консоль попадают только ошибки (logErr), поэтому по логам видно только провалы:
   - ошибок нет, но оригинал не открылся → проблема не в ошибке (меню сменило триггер), временно вернуть отладочные логи (по шагам 2-4) и повторить;
   - «fetch: кнопка «Ещё» не найдена» → findMoreButton не нашёл «Ещё» (изменился DOM панели);
   - «fireHoverSequence: ошибка ...» → сломался конструктор событий (см. песочницу TM: никакого view: window);
   - «fetch: пункт «Открыть оригинал» не найден за 2000мс» + «похожих попапов в DOM: N» → меню не открывается (VK сменил триггер: hover → click/pointerdown, или кнопку искать иначе) либо пункт называется иначе;
   - «fetch: у пункта меню нет ссылки» + outerHTML → изменилась разметка пункта меню;
   - «ФОЛБЭК на src (ресайз)» → меню не дало ссылку, открылся/скачался ресайз;
   - «cs=max не загрузился» → запасной URL по `as=` не открылся.
2. Снять актуальный DOM вьюера: в консоли на открытом фото выполнить хелпер (скопировать строку целиком):
   `(()=>{const a=[...document.querySelectorAll('button[aria-expanded], [role="button"]')].map(b=>b.outerHTML.slice(0,300)); console.log('[VK-Hotkey] кнопки: ' + a.join(' || ')); console.log('[VK-Hotkey] диалог: ' + (document.querySelector('[role="dialog"]')||document.body).outerHTML.slice(0,4000));})()`
   (если в консоли кавычки ломаются — отдавать пользователю код однострочником, который он вставит в консоль).
3. Если нужно поймать именно попап меню: он закрывается на blur и в Elements не инспектируется. Использовать временный дампер прямо в скрипте: после fireHoverSequence поллить DOM 2 сек и логировать outerHTML новых узлов вне SEL_VIEWER (или попросить пользователя включить Rendering → Emulate a focused page и посчитать меню руками). После снятия разметки дампер убрать.
4. Проверить ключевые опоры в разметке (data-атрибуты/ARIA/title/тексты/href), НЕ хэш-классы. Обновить только сломанный шаг (findMoreButton / findOriginalMenuItem / fireHoverSequence / extract href).
5. Если пункт меню перестал быть <a href>: посмотреть фактический тег/атрибут (data-href, дочерний a, неизвестный атрибут) и чтить его в fetchOriginalFromMenu.
6. Если скрытие «Ещё» (hideMoreButton) мешает меню — вернуть видимую кнопку: убрать вызов hideMoreButton в addLinks (или поставить REMOVE_MORE_BUTTON=false и не скрывать).
7. Если VK снова переименует/удалит тексты (напр. пункт перестанет зваться «Открыть оригинал») — сверять по фактическому menu HTML, а не гадать; при невозможности — жить на фолбэке src/cs=max.
8. После правки: поднять @version (patch/minor по правилам), обновить этот AGENTS.md, попросить перевставить файл в Tampermonkey и прислать новый лог.

## ИСТОРИЯ ВЕРСИЙ (кратко)
- 1.8: старая вёрстка VK (селекторы #pv_photo и т.п.), умерла с редизайном.
- 1.9: новая вёрстка, поиск по data-*/ARIA/title/текстам, оригинал: buildUpgradedUrl + probeImage.
- 1.10.x: открытие меню программно; выяснилось, что нужно hover, а не click; убрано view: window; логи обвязаны; 1.10.7 — рабочее открытие оригинала из меню (~100 мс).
- 1.11: план Б (перехват клика) сделали и откатили; 1.11.0 — Save на оригинале + hideMoreButton; 1.11.1–1.11.4 — оформление ссылок (цвет #5181b8, скруглённая подложка, один разделитель, прижатие к правому краю).
- Русский, кратко. Правки вносить в единственный `VK Image View Hotkey.txt` (поднимая @version), либо готовым блоком для вставки в Tampermonkey. Не добавлять лишних фич/рефакторинга.
