/*
 * Driver interface localization.
 *
 * Provides Danish, Swedish, Polish, and Arabic text for the driver application.
 * Danish interface strings are translation keys; dictionary values provide the
 * other three languages. Owns language selection, locale formatting, and RTL
 * presentation so static markup and dynamically rendered views share one locale.
 */
const DRIVER_TRANSLATIONS = {
    'Sprog:': ['Språk:', 'Język:', 'اللغة:'],
    Sprog: ['Språk', 'Język', 'اللغة'],
    Offline: ['Frånkopplad', 'Brak połączenia', 'غير متصل'],
    'Synkroniserer...': ['Synkroniserar...', 'Synchronizowanie...', 'جارٍ المزامنة...'],
    Synkroniseret: ['Synkroniserat', 'Zsynchronizowano', 'تمت المزامنة'],
    'Afventer synkronisering': ['Väntar på synkronisering', 'Oczekuje na synchronizację', 'بانتظار المزامنة'],
    'Synkronisering fejlede': ['Synkroniseringen misslyckades', 'Synchronizacja nie powiodła się', 'فشلت المزامنة'],
    'Chauffør og pinkode skal udfyldes': ['Förare och PIN-kod måste fyllas i', 'Należy podać kierowcę i kod PIN', 'يجب إدخال السائق ورمز PIN'],
    'Transport Chauffør App': ['Transportörsapp', 'Aplikacja transportowa', 'تطبيق النقل'],
    'Chauffør Login': ['Förarloggning', 'Logowanie kierowcy', 'تسجيل دخول السائق'],
    'Vælg Chauffør:': ['Välj förare:', 'Wybierz kierowcę:', 'اختر السائق:'],
    'Pinkode:': ['PIN-kod:', 'Kod PIN:', 'رمز PIN:'],
    'Indtast pinkode (f.eks. 1234)': ['Ange PIN-kod (t.ex. 1234)', 'Wpisz kod PIN (np. 1234)', 'أدخل رمز PIN (مثال: 1234)'],
    'Log ind': ['Logga in', 'Zaloguj się', 'تسجيل الدخول'],
    'Logger ind...': ['Loggar in...', 'Logowanie...', 'جارٍ تسجيل الدخول...'],
    Chauffør: ['Förare', 'Kierowca', 'السائق'],
    'Log ud': ['Logga ut', 'Wyloguj się', 'تسجيل الخروج'],
    'Ingen tur valgt': ['Ingen rutt vald', 'Nie wybrano trasy', 'لم يتم اختيار مسار'],
    Dato: ['Datum', 'Data', 'التاريخ'],
    'Position ikke startet': ['Positionering har inte startat', 'Lokalizacja nie została uruchomiona', 'لم يبدأ تحديد الموقع'],
    'Skift tur': ['Byt rutt', 'Zmień trasę', 'تغيير المسار'],
    'Dine Ture': ['Dina rutter', 'Twoje trasy', 'مساراتك'],
    Historik: ['Historik', 'Historia', 'السجل'],
    '‹ Ture': ['‹ Rutter', '‹ Trasy', '‹ المسارات'],
    Rutehistorik: ['Rutt historik', 'Historia tras', 'سجل المسارات'],
    '‹ Historik': ['‹ Historik', '‹ Historia', '‹ السجل'],
    'Stop på Turen': ['Stopp på rutten', 'Przystanki na trasie', 'المحطات على المسار'],
    Plukliste: ['Plocklista', 'Lista kompletacji', 'قائمة التجهيز'],
    '‹ Stop': ['‹ Stopp', '‹ Przystanki', '‹ المحطات'],
    'Scan eller indtast kolli-ID': ['Skanna eller ange kolli-ID', 'Zeskanuj lub wpisz ID paczki', 'امسح أو أدخل رقم الطرد'],
    Scan: ['Skanna', 'Skanuj', 'مسح'],
    'Afslut plukliste': ['Slutför plocklistan', 'Zakończ kompletowanie', 'إنهاء قائمة التجهيز'],
    'Henter ture...': ['Hämtar rutter...', 'Pobieranie tras...', 'جارٍ تحميل المسارات...'],
    'Ingen ture fundet for denne chauffør.': ['Inga rutter hittades för den här föraren.', 'Nie znaleziono tras dla tego kierowcy.', 'لم يتم العثور على مسارات لهذا السائق.'],
    'Tur i gang': ['Rutt pågår', 'Trasa w toku', 'المسار قيد التنفيذ'],
    'Dato:': ['Datum:', 'Data:', 'التاريخ:'],
    'Status:': ['Status:', 'Status:', 'الحالة:'],
    'Åbn tur': ['Öppna rutt', 'Otwórz trasę', 'فتح المسار'],
    'Fejl ved indlæsning af ture.': ['Fel vid hämtning av rutter.', 'Błąd podczas wczytywania tras.', 'حدث خطأ أثناء تحميل المسارات.'],
    'Henter historik...': ['Hämtar historik...', 'Pobieranie historii...', 'جارٍ تحميل السجل...'],
    'Ingen historiske ture fundet.': ['Inga tidigare rutter hittades.', 'Nie znaleziono wcześniejszych tras.', 'لم يتم العثور على مسارات سابقة.'],
    'Vis stop': ['Visa stopp', 'Pokaż przystanki', 'عرض المحطات'],
    'Fejl ved indlæsning af historik.': ['Fel vid hämtning av historik.', 'Błąd podczas wczytywania historii.', 'حدث خطأ أثناء تحميل السجل.'],
    'Henter stop...': ['Hämtar stopp...', 'Pobieranie przystanków...', 'جارٍ تحميل المحطات...'],
    'Kunne ikke hente ture': ['Det gick inte att hämta rutterna', 'Nie udało się pobrać tras', 'تعذر تحميل المسارات'],
    'Kunne ikke hente historik': ['Det gick inte att hämta historiken', 'Nie udało się pobrać historii', 'تعذر تحميل السجل'],
    'Kunne ikke hente turdetaljer': ['Det gick inte att hämta ruttinformation', 'Nie udało się pobrać szczegółów trasy', 'تعذر تحميل تفاصيل المسار'],
    'Ingen stop på denne tur.': ['Inga stopp på den här rutten.', 'Brak przystanków na tej trasie.', 'لا توجد محطات على هذا المسار.'],
    'Fejl ved indlæsning af turdetaljer.': ['Fel vid hämtning av ruttdetaljer.', 'Błąd podczas wczytywania szczegółów trasy.', 'حدث خطأ أثناء تحميل تفاصيل المسار.'],
    'Henter pakker...': ['Hämtar paket...', 'Pobieranie paczek...', 'جارٍ تحميل الطرود...'],
    'Pluklisten er afsluttet': ['Plocklistan är klar', 'Lista kompletacji została zakończona', 'اكتملت قائمة التجهيز'],
    'Afsluttet': ['Slutförd', 'Zakończono', 'مكتملة'],
    'Afslut plukliste': ['Slutför plocklistan', 'Zakończ kompletowanie', 'إنهاء قائمة التجهيز'],
    'Kunne ikke hente pluklisten': ['Det gick inte att hämta plocklistan', 'Nie udało się pobrać listy kompletacji', 'تعذر تحميل قائمة التجهيز'],
    'Fejl ved indlæsning af pluklisten.': ['Fel vid hämtning av plocklistan.', 'Błąd podczas wczytywania listy kompletacji.', 'حدث خطأ أثناء تحميل قائمة التجهيز.'],
    'Ingen pakker på denne tur.': ['Inga paket på den här rutten.', 'Brak paczek na tej trasie.', 'لا توجد طرود على هذا المسار.'],
    'Vis detaljer': ['Visa detaljer', 'Pokaż szczegóły', 'عرض التفاصيل'],
    'Skjul detaljer': ['Dölj detaljer', 'Ukryj szczegóły', 'إخفاء التفاصيل'],
    Scannet: ['Skannat', 'Zeskanowano', 'تم المسح'],
    'Markér scannet': ['Markera som skannat', 'Oznacz jako zeskanowane', 'وضع علامة تم المسح'],
    Handling: ['Åtgärd', 'Działanie', 'إجراء'],
    'Luk handlinger': ['Stäng åtgärder', 'Zamknij działania', 'إغلاق الإجراءات'],
    'Emballage defekt': ['Förpackning skadad', 'Uszkodzone opakowanie', 'تغليف تالف'],
    Mangler: ['Saknas', 'Brak', 'مفقود'],
    'Kræver lagerbekræftelse, som ikke findes i HTML-simulatoren endnu': ['Kräver lagerbekräftelse, som ännu inte finns i HTML-simulatorn', 'Wymaga potwierdzenia magazynu, którego nie ma jeszcze w symulatorze HTML', 'يتطلب تأكيد المخزون، وهو غير متاح بعد في محاكي HTML'],
    'Kunne ikke opdatere pakkevisningen': ['Det gick inte att uppdatera paketvyn', 'Nie udało się zaktualizować widoku paczek', 'تعذر تحديث عرض الطرود'],
    'Pakkestatus kunne ikke gemmes': ['Paketstatus kunde inte sparas', 'Nie udało się zapisać statusu paczki', 'تعذر حفظ حالة الطرد'],
    'Pakkestatus gemt': ['Paketstatus sparad', 'Zapisano status paczki', 'تم حفظ حالة الطرد'],
    'Billedet kunne ikke uploades': ['Bilden kunde inte laddas upp', 'Nie udało się przesłać zdjęcia', 'تعذر تحميل الصورة'],
    'Billedet er gemt offline og venter på synkronisering': ['Bilden är sparad offline och väntar på synkronisering', 'Zdjęcie zapisano offline i oczekuje na synchronizację', 'حُفظت الصورة دون اتصال وهي بانتظار المزامنة'],
    'Billedet kunne ikke gemmes offline': ['Bilden kunde inte sparas offline', 'Nie udało się zapisać zdjęcia offline', 'تعذر حفظ الصورة دون اتصال'],
    'Underskriften er gemt offline og venter på synkronisering': ['Underskriften är sparad offline och väntar på synkronisering', 'Podpis zapisano offline i oczekuje na synchronizację', 'حُفظ التوقيع دون اتصال وهو بانتظار المزامنة'],
    'Underskriften kunne ikke gemmes offline': ['Underskriften kunde inte sparas offline', 'Nie udało się zapisać podpisu offline', 'تعذر حفظ التوقيع دون اتصال'],
    'Pakke gemt offline og venter på synkronisering': ['Paketet är sparat offline och väntar på synkronisering', 'Paczka została zapisana offline i oczekuje na synchronizację', 'حُفظ الطرد دون اتصال وهو بانتظار المزامنة'],
    'Manuel pakkemarkering gemt offline og venter på synkronisering': ['Manuell paketmarkering är sparad offline och väntar på synkronisering', 'Ręczne oznaczenie paczki zapisano offline i oczekuje na synchronizację', 'حُفظ التحديد اليدوي للطرد دون اتصال وهو بانتظار المزامنة'],
    'Offline-scanning kunne ikke gemmes': ['Offlineskanningen kunde inte sparas', 'Nie udało się zapisać skanowania offline', 'تعذر حفظ المسح دون اتصال'],
    'Begivenheden er gemt offline og venter på synkronisering': ['Händelsen är sparad offline och väntar på synkronisering', 'Zdarzenie zapisano offline i oczekuje na synchronizację', 'حُفظ الحدث دون اتصال وهو بانتظار المزامنة'],
    'Begivenheden venter på synkronisering': ['Händelsen väntar på synkronisering', 'Zdarzenie oczekuje na synchronizację', 'الحدث بانتظار المزامنة'],
    'Kommentaren er gemt offline og venter på synkronisering': ['Kommentaren är sparad offline och väntar på synkronisering', 'Komentarz zapisano offline i oczekuje na synchronizację', 'حُفظ التعليق دون اتصال وهو بانتظار المزامنة'],
    'Kommentaren kunne ikke gemmes offline': ['Kommentaren kunde inte sparas offline', 'Nie udało się zapisać komentarza offline', 'تعذر حفظ التعليق دون اتصال'],
    'Kommentar afventer synkronisering': ['Kommentaren väntar på synkronisering', 'Komentarz oczekuje na synchronizację', 'التعليق بانتظار المزامنة'],
    'Leveringen er gemt offline og venter på synkronisering': ['Leveransen är sparad offline och väntar på synkronisering', 'Dostawę zapisano offline i oczekuje na synchronizację', 'حُفظ التسليم دون اتصال وهو بانتظار المزامنة'],
    'Nulstilling er gemt offline og venter på synkronisering': ['Återställningen är sparad offline och väntar på synkronisering', 'Reset zapisano offline i oczekuje na synchronizację', 'حُفظت إعادة التعيين دون اتصال وهي بانتظار المزامنة'],
    'Leveringsstatus kunne ikke gemmes offline': ['Leveransstatus kunde inte sparas offline', 'Nie udało się zapisać statusu dostawy offline', 'تعذر حفظ حالة التسليم دون اتصال'],
    'Nulstilling kunne ikke gemmes offline': ['Återställningen kunde inte sparas offline', 'Nie udało się zapisać resetu offline', 'تعذر حفظ إعادة التعيين دون اتصال'],
    'Pluklisten kunne ikke afsluttes': ['Plocklistan kunde inte slutföras', 'Nie udało się zakończyć kompletowania', 'تعذر إنهاء قائمة التجهيز'],
    'Pakken findes ikke på denne rute': ['Paketet finns inte på den här rutten', 'Paczki nie ma na tej trasie', 'الطرد غير موجود على هذا المسار'],
    'Pakken er allerede scannet': ['Paketet är redan skannat', 'Paczka została już zeskanowana', 'تم مسح الطرد بالفعل'],
    'Henter levering...': ['Hämtar leverans...', 'Pobieranie dostawy...', 'جارٍ تحميل التسليم...'],
    'Henter muligheder...': ['Hämtar alternativ...', 'Pobieranie opcji...', 'جارٍ تحميل الخيارات...'],
    'Henter begivenheder...': ['Hämtar händelser...', 'Pobieranie zdarzeń...', 'جارٍ تحميل الأحداث...'],
    'Henter kommentarer...': ['Hämtar kommentarer...', 'Pobieranie komentarzy...', 'جارٍ تحميل التعليقات...'],
    'Henter underskrift...': ['Hämtar underskrift...', 'Pobieranie podpisu...', 'جارٍ تحميل التوقيع...'],
    'Kunne ikke hente pluklisten': ['Det gick inte att hämta plocklistan', 'Nie udało się pobrać listy kompletacji', 'تعذر تحميل قائمة التجهيز'],
    'Kunne ikke hente stop': ['Det gick inte att hämta stoppen', 'Nie udało się pobrać przystanków', 'تعذر تحميل المحطات'],
    'Fejl ved indlæsning af stop': ['Fel vid hämtning av stopp', 'Błąd podczas wczytywania przystanków', 'حدث خطأ أثناء تحميل المحطات'],
    Levering: ['Leverans', 'Dostawa', 'التسليم'],
    'Scan stregkode': ['Skanna streckkod', 'Skanuj kod kreskowy', 'مسح الرمز الشريطي'],
    Begivenhed: ['Händelse', 'Zdarzenie', 'حدث'],
    Billeder: ['Bilder', 'Zdjęcia', 'الصور'],
    Kommentar: ['Kommentar', 'Komentarz', 'تعليق'],
    Underskrift: ['Underskrift', 'Podpis', 'التوقيع'],
    Udfør: ['Utför', 'Wykonaj', 'تنفيذ'],
    'Telefonnummer ikke registreret': ['Telefonnummer saknas', 'Brak numeru telefonu', 'رقم الهاتف غير مسجل'],
    'Indtast kundens telefonnummer': ['Ange kundens telefonnummer', 'Wpisz numer telefonu klienta', 'أدخل رقم هاتف العميل'],
    'Kundens telefonnummer': ['Kundens telefonnummer', 'Numer telefonu klienta', 'رقم هاتف العميل'],
    'Kundeinformation': ['Kundinformation', 'Informacje o kliencie', 'معلومات العميل'],
    'Send SMS': ['Skicka SMS', 'Wyślij SMS', 'إرسال رسالة نصية'],
    'Ring kunden op': ['Ring kunden', 'Zadzwoń do klienta', 'اتصل بالعميل'],
    'Må stilles foran dør i gadeplan': ['Ska lämnas framför dörren på markplan', 'Pozostawić przed drzwiami na parterze', 'يُترك أمام الباب على مستوى الشارع'],
    'Kopiér tracking-link': ['Kopiera spårningslänk', 'Kopiuj link śledzenia', 'نسخ رابط التتبع'],
    Kolli: ['Kolli', 'Paczki', 'الطرود'],
    Vægt: ['Vikt', 'Waga', 'الوزن'],
    Volumen: ['Volym', 'Objętość', 'الحجم'],
    'Navigér til kunde': ['Navigera till kunden', 'Nawiguj do klienta', 'التنقل إلى العميل'],
    Indhold: ['Innehåll', 'Zawartość', 'المحتوى'],
    'Stop nr.': ['Stopp nr.', 'Nr przystanku', 'رقم المحطة'],
    Status: ['Status', 'Status', 'الحالة'],
    Leveringstidspunkt: ['Leveranstid', 'Czas dostawy', 'وقت التسليم'],
    Leveringsfoto: ['Leveransfoto', 'Zdjęcie dostawy', 'صورة التسليم'],
    'Levering gennemført': ['Leverans slutförd', 'Dostawa zrealizowana', 'اكتمل التسليم'],
    'Markér som Ikke Leveret': ['Markera som ej levererad', 'Oznacz jako niedostarczone', 'وضع علامة لم يتم التسليم'],
    'Leveret uden billede': ['Levererad utan bild', 'Dostarczono bez zdjęcia', 'تم التسليم بدون صورة'],
    'Levér ordre': ['Leverera order', 'Dostarcz zamówienie', 'تسليم الطلب'],
    'Telefonnummer ikke registreret': ['Telefonnummer saknas', 'Brak numeru telefonu', 'رقم الهاتف غير مسجل'],
    'Start navigation to': ['Starta navigering till', 'Rozpocznij nawigację do', 'ابدأ التنقل إلى'],
    'Henter begivenheder...': ['Hämtar händelser...', 'Pobieranie zdarzeń...', 'جارٍ تحميل الأحداث...'],
    'Kunne ikke hente begivenheder': ['Det gick inte att hämta händelser', 'Nie udało się pobrać zdarzeń', 'تعذر تحميل الأحداث'],
    'Fejl ved indlæsning af begivenheder': ['Fel vid hämtning av händelser', 'Błąd podczas wczytywania zdarzeń', 'حدث خطأ أثناء تحميل الأحداث'],
    'Kunne ikke gemme begivenhed': ['Det gick inte att spara händelsen', 'Nie udało się zapisać zdarzenia', 'تعذر حفظ الحدث'],
    'Fejl ved gemning af begivenhed': ['Fel när händelsen sparades', 'Błąd podczas zapisywania zdarzenia', 'حدث خطأ أثناء حفظ الحدث'],
    'Varer afhentet': ['Varor hämtade', 'Towar odebrany', 'تم استلام البضائع'],
    'Ingen hjemme': ['Ingen hemma', 'Nikogo nie ma w domu', 'لا يوجد أحد في المنزل'],
    'Fejl i adresse': ['Fel adress', 'Błędny adres', 'خطأ في العنوان'],
    'Sat u/kvittering': ['Lämnad utan kvittens', 'Pozostawiono bez potwierdzenia', 'تم الترك بدون إيصال'],
    'Modt. Nægtet': ['Mottagning nekad', 'Odmowa przyjęcia', 'تم رفض الاستلام'],
    'Ny kommentar': ['Ny kommentar', 'Nowy komentarz', 'تعليق جديد'],
    'Skriv ny kommentar for dette stop': ['Skriv en ny kommentar för det här stoppet', 'Wpisz nowy komentarz do tego przystanku', 'اكتب تعليقًا جديدًا لهذه المحطة'],
    'Gem og luk': ['Spara och stäng', 'Zapisz i zamknij', 'حفظ وإغلاق'],
    'Fejl ved indlæsning af kommentarer': ['Fel vid hämtning av kommentarer', 'Błąd podczas wczytywania komentarzy', 'حدث خطأ أثناء تحميل التعليقات'],
    'Ingen kommentarer endnu.': ['Inga kommentarer ännu.', 'Brak komentarzy.', 'لا توجد تعليقات بعد.'],
    'Kunne ikke hente kommentarer': ['Det gick inte att hämta kommentarer', 'Nie udało się pobrać komentarzy', 'تعذر تحميل التعليقات'],
    'Kunne ikke gemme kommentar': ['Det gick inte att spara kommentaren', 'Nie udało się zapisać komentarza', 'تعذر حفظ التعليق'],
    'Fejl ved gemning af kommentar': ['Fel när kommentaren sparades', 'Błąd podczas zapisywania komentarza', 'حدث خطأ أثناء حفظ التعليق'],
    'Tegn underskrift': ['Rita underskrift', 'Narysuj podpis', 'ارسم التوقيع'],
    'Eksisterende underskrift': ['Befintlig underskrift', 'Istniejący podpis', 'التوقيع الحالي'],
    Ryd: ['Rensa', 'Wyczyść', 'مسح'],
    'Gem underskrift': ['Spara underskrift', 'Zapisz podpis', 'حفظ التوقيع'],
    'Underskrift kunne ikke gemmes': ['Underskriften kunde inte sparas', 'Nie udało się zapisać podpisu', 'تعذر حفظ التوقيع'],
    'Kunne ikke gemme underskrift': ['Det gick inte att spara underskriften', 'Nie udało się zapisać podpisu', 'تعذر حفظ التوقيع'],
    'Fejl ved upload af underskrift': ['Fel vid uppladdning av underskrift', 'Błąd podczas przesyłania podpisu', 'حدث خطأ أثناء تحميل التوقيع'],
    'Tracking-link kopieret': ['Spårningslänken har kopierats', 'Skopiowano link śledzenia', 'تم نسخ رابط التتبع'],
    'Tracking-link kunne ikke oprettes': ['Det gick inte att skapa spårningslänken', 'Nie udało się utworzyć linku śledzenia', 'تعذر إنشاء رابط التتبع'],
    'SMS-forsøget er skrevet i loggen': ['SMS-försöket har loggats', 'Zapisano próbę wysłania SMS-a', 'تم تسجيل محاولة إرسال الرسالة'],
    'SMS-forsøget kunne ikke logges': ['SMS-försöket kunde inte loggas', 'Nie udało się zapisać próby wysłania SMS-a', 'تعذر تسجيل محاولة إرسال الرسالة'],
    'Netværksfejl ved SMS-logning': ['Nätverksfel vid SMS-loggning', 'Błąd sieci podczas zapisywania SMS-a', 'خطأ في الشبكة أثناء تسجيل الرسالة'],
    'Fejl ved upload af billede': ['Fel vid uppladdning av bild', 'Błąd podczas przesyłania zdjęcia', 'حدث خطأ أثناء تحميل الصورة'],
    'Netværksfejl ved upload': ['Nätverksfel vid uppladdning', 'Błąd sieci podczas przesyłania', 'خطأ في الشبكة أثناء التحميل'],
    'Fejl ved opdatering': ['Fel vid uppdatering', 'Błąd podczas aktualizacji', 'حدث خطأ أثناء التحديث'],
    'Netværksfejl ved opdatering': ['Nätverksfel vid uppdatering', 'Błąd sieci podczas aktualizacji', 'خطأ في الشبكة أثناء التحديث'],
    'Fejl ved nulstilling af levering': ['Fel när leveransen återställdes', 'Błąd podczas resetowania dostawy', 'حدث خطأ أثناء إعادة تعيين التسليم'],
    'Netværksfejl ved nulstilling': ['Nätverksfel vid återställning', 'Błąd sieci podczas resetowania', 'خطأ في الشبكة أثناء إعادة التعيين'],
    'Indtast pinkode': ['Ange PIN-kod', 'Wpisz kod PIN', 'أدخل رمز PIN'],
    'Husk at starte Traccar Client (Continuous tracking), så din position sendes under navigation.': ['Kom ihåg att starta Traccar Client (Continuous tracking) så att din position skickas under navigering.', 'Pamiętaj, aby uruchomić Traccar Client (Continuous tracking), aby Twoja lokalizacja była wysyłana podczas nawigacji.', 'تذكر تشغيل Traccar Client (Continuous tracking) لإرسال موقعك أثناء التنقل.'],
    'Husk at slå Traccar Client fra (Continuous tracking), så din position ikke længere sendes.': ['Kom ihåg att stänga av Traccar Client (Continuous tracking) så att din position inte längre skickas.', 'Pamiętaj, aby wyłączyć Traccar Client (Continuous tracking), aby Twoja lokalizacja nie była już wysyłana.', 'تذكر إيقاف Traccar Client (Continuous tracking) حتى لا يتم إرسال موقعك بعد الآن.'],
    'Kunne ikke logge ind': ['Det gick inte att logga in', 'Nie udało się zalogować', 'تعذر تسجيل الدخول'],
    'Sprogindstillingen kunne ikke gemmes': ['Språkinställningen kunde inte sparas', 'Nie udało się zapisać ustawienia języka', 'تعذر حفظ إعداد اللغة'],
    'For mange loginforsøg. Prøv igen senere.': ['För många inloggningsförsök. Försök igen senare.', 'Zbyt wiele prób logowania. Spróbuj ponownie później.', 'محاولات تسجيل دخول كثيرة. حاول مرة أخرى لاحقًا.'],
    'For mange sprogændringer. Prøv igen senere.': ['För många språkändringar. Försök igen senare.', 'Zbyt wiele zmian języka. Spróbuj ponownie później.', 'تغييرات كثيرة على اللغة. حاول مرة أخرى لاحقًا.'],
    'Forkert chauffør eller pinkode': ['Fel förare eller PIN-kod', 'Nieprawidłowy kierowca lub kod PIN', 'السائق أو رمز PIN غير صحيح'],
    'Serveren returnerede et ugyldigt svar': ['Servern returnerade ett ogiltigt svar', 'Serwer zwrócił nieprawidłową odpowiedź', 'أعاد الخادم استجابة غير صالحة'],
    'Scan stregkode og tilføj billede før levering udføres': ['Skanna streckkoden och lägg till ett foto innan leveransen slutförs', 'Zeskanuj kod kreskowy i dodaj zdjęcie przed realizacją dostawy', 'امسح الرمز الشريطي وأضف صورة قبل إتمام التسليم'],
    'Kamerascanning understøttes ikke i denne browser. Brug manuel indtastning.': ['Kameraskanning stöds inte i den här webbläsaren. Ange koden manuellt.', 'Skanowanie aparatem nie jest obsługiwane w tej przeglądarce. Wpisz kod ręcznie.', 'المسح بالكاميرا غير مدعوم في هذا المتصفح. أدخل الرمز يدويًا.'],
    'Kamera kunne ikke startes. Brug manuel indtastning.': ['Kameran kunde inte startas. Ange koden manuellt.', 'Nie można uruchomić aparatu. Wpisz kod ręcznie.', 'تعذر تشغيل الكاميرا. أدخل الرمز يدويًا.'],
    'Indtast stregkode manuelt': ['Ange streckkoden manuellt', 'Wpisz kod kreskowy ręcznie', 'أدخل الرمز الشريطي يدويًا'],
    'Scan med kamera': ['Skanna med kamera', 'Skanuj aparatem', 'المسح بالكاميرا'],
    'Fundet ID:': ['Hittat ID:', 'Znalezione ID:', 'المعرّف الذي تم العثور عليه:'],
    Luk: ['Stäng', 'Zamknij', 'إغلاق'],
    Pakke: ['Paket', 'Paczka', 'طرد'],
    Manuel: ['Manuell', 'Ręcznie', 'يدوي'],
    'Forkert pakke': ['Fel paket', 'Nieprawidłowa paczka', 'طرد غير صحيح'],
    'Pakke scannet': ['Paket skannat', 'Zeskanowano paczkę', 'تم مسح الطرد'],
    'Netværksfejl ved scanning': ['Nätverksfel vid skanning', 'Błąd sieci podczas skanowania', 'خطأ في الشبكة أثناء المسح'],
    'Pakke markeret manuelt offline': ['Paket markerat manuellt offline', 'Paczkę oznaczono ręcznie w trybie offline', 'تم وضع علامة على الطرد يدويًا دون اتصال'],
    'Kamera kunne ikke startes. Brug manuel indtastning.': ['Kameran kunde inte startas. Ange koden manuellt.', 'Nie można uruchomić aparatu. Wpisz kod ręcznie.', 'تعذر تشغيل الكاميرا. أدخل الرمز يدويًا.'],
    'Scan stregkode og tilføj billede før levering udføres': ['Skanna streckkoden och lägg till ett foto innan leveransen slutförs', 'Zeskanuj kod kreskowy i dodaj zdjęcie przed realizacją dostawy', 'امسح الرمز الشريطي وأضف صورة قبل إتمام التسليم'],
    'Kunne ikke hente pakker': ['Det gick inte att hämta paketen', 'Nie udało się pobrać paczek', 'تعذر تحميل الطرود'],
    'Fejl ved indlæsning af pakker': ['Fel vid hämtning av paket', 'Błąd podczas wczytywania paczek', 'حدث خطأ أثناء تحميل الطرود'],
    'Pakkelisten er ikke hentet til offlinebrug': ['Paketlistan har inte hämtats för offlineanvändning', 'Lista paczek nie została pobrana do pracy offline', 'لم يتم تنزيل قائمة الطرود للاستخدام دون اتصال'],
    'Offline-markering kunne ikke gemmes': ['Offline-markeringen kunde inte sparas', 'Nie udało się zapisać oznaczenia offline', 'تعذر حفظ العلامة دون اتصال'],
    'TRANSPORT OG LOGISTIK': ['TRANSPORT OCH LOGISTIK', 'TRANSPORT I LOGISTYKA', 'النقل والخدمات اللوجستية'],
    'Ordrenr:': ['Ordernr:', 'Nr zamówienia:', 'رقم الطلب:'],
    'Ordre': ['Order', 'Zamówienie', 'الطلب'],
    'Aktiv Tur': ['Aktiv rutt', 'Aktywna trasa', 'المسار النشط'],
    'kolli scannet': ['kolli skannade', 'paczki zeskanowane', 'طرود تم مسحها'],
    VENTER: ['VÄNTAR', 'OCZEKUJE', 'قيد الانتظار'],
    LEVERET: ['LEVERERAD', 'DOSTARCZONO', 'تم التسليم'],
    MANGLER: ['SAKNAS', 'BRAK', 'مفقود'],
    RETUR: ['RETUR', 'ZWROT', 'إرجاع'],
    'LEVERET MED FORBEHOLD': ['LEVERERAD MED ANMÄRKNING', 'DOSTARCZONO Z ZASTRZEŻENIEM', 'تم التسليم مع تحفظ'],
    'I GANG': ['PÅGÅR', 'W TOKU', 'قيد التنفيذ'],
    'EMBALLAGE DEFEKT': ['FÖRPACKNING SKADAD', 'USZKODZONE OPAKOWANIE', 'تغليف تالف'],
    MODTAGET: ['MOTTAGEN', 'ODEBRANO', 'تم الاستلام'],
    SCANNET: ['SKANNAD', 'ZESKANOWANO', 'تم المسح'],
    ANKOMMET: ['ANKOMMEN', 'DOSTARCZONO', 'وصل'],
    'VARER AFHENTET': ['VAROR HÄMTADE', 'TOWAR ODEBRANY', 'تم استلام البضائع'],
    'INGEN HJEMME': ['INGEN HEMMA', 'NIKOGO NIE MA W DOMU', 'لا يوجد أحد في المنزل'],
    'FEJL I ADRESSE': ['FEL ADRESS', 'BŁĘDNY ADRES', 'خطأ في العنوان'],
    'SAT U/KVITTERING': ['LÄMNAD UTAN KVITTENS', 'POZOSTAWIONO BEZ POTWIERDZENIA', 'تم الترك بدون إيصال'],
    'MODTAGELSE NÆGTET': ['MOTTAGNING NEKAD', 'ODMOWA PRZYJĘCIA', 'تم رفض الاستلام'],
    PLANLAGT: ['PLANERAD', 'ZAPLANOWANO', 'مخطط'],
    AFSLUTTET: ['AVSLUTAD', 'ZAKOŃCZONO', 'مكتمل'],
    'Lars Jensen (Chauffør 1)': ['Lars Jensen (Förare 1)', 'Lars Jensen (Kierowca 1)', 'لارس ينسن (السائق 1)'],
    'Mette Hansen (Chauffør 2)': ['Mette Hansen (Förare 2)', 'Mette Hansen (Kierowca 2)', 'ميتّه هانسن (السائق 2)'],
    'Anders Nielsen (Chauffør 3)': ['Anders Nielsen (Förare 3)', 'Anders Nielsen (Kierowca 3)', 'أندرس نيلسن (السائق 3)'],
    Systemovervågning: ['Systemövervakning', 'Monitor systemu', 'مراقبة النظام'],
    'Ikke forbundet': ['Inte ansluten', 'Niepołączono', 'غير متصل'],
    Forbundet: ['Ansluten', 'Połączono', 'متصل'],
    'Monitor-token': ['Övervakningstoken', 'Token monitora', 'رمز مراقبة النظام'],
    'Indtast monitor-token': ['Ange övervakningstoken', 'Wpisz token monitora', 'أدخل رمز مراقبة النظام'],
    Forbind: ['Anslut', 'Połącz', 'اتصال'],
    Diskplads: ['Diskutrymme', 'Miejsce na dysku', 'مساحة القرص'],
    'Monitor-adgang nægtet': ['Åtkomst till övervakningen nekad', 'Odmowa dostępu do monitora', 'تم رفض الوصول إلى المراقبة'],
    'Monitor-metrics er midlertidigt utilgængelige': ['Övervakningsvärden är tillfälligt otillgängliga', 'Metryki monitora są tymczasowo niedostępne', 'مقاييس المراقبة غير متاحة مؤقتًا'],
    'Monitor kunne ikke hentes': ['Det gick inte att hämta övervakningen', 'Nie udało się pobrać monitora', 'تعذر تحميل بيانات المراقبة'],
    'Senest opdateret:': ['Senast uppdaterad:', 'Ostatnia aktualizacja:', 'آخر تحديث:'],
    'Følg levering': ['Följ leveransen', 'Śledź dostawę', 'تتبع التسليم'],
    'Kort med seneste chaufførposition': ['Karta med förarens senaste position', 'Mapa z ostatnią pozycją kierowcy', 'خريطة بآخر موقع للسائق'],
    'Kontrollerer tracking-link...': ['Kontrollerar spårningslänken...', 'Sprawdzanie linku śledzenia...', 'جارٍ التحقق من رابط التتبع...'],
    'Tracking-linket mangler eller er ikke gyldigt.': ['Spårningslänken saknas eller är ogiltig.', 'Brak linku śledzenia lub jest on nieprawidłowy.', 'رابط التتبع مفقود أو غير صالح.'],
    'Tracking-linket er udløbet eller ikke gyldigt.': ['Spårningslänken har gått ut eller är ogiltig.', 'Link śledzenia wygasł lub jest nieprawidłowy.', 'انتهت صلاحية رابط التتبع أو أنه غير صالح.'],
    'Chaufførens position er endnu ikke modtaget.': ['Förarens position har inte tagits emot ännu.', 'Nie otrzymano jeszcze pozycji kierowcy.', 'لم يتم استلام موقع السائق بعد.'],
    'Tracking er midlertidigt utilgængelig.': ['Spårningen är tillfälligt otillgänglig.', 'Śledzenie jest tymczasowo niedostępne.', 'التتبع غير متاح مؤقتًا.'],
    'Nøjagtighed ca.': ['Noggrannhet cirka', 'Dokładność około', 'الدقة حوالي'],
    'Database': ['Databas', 'Baza danych', 'قاعدة البيانات'],
    'Zoom in': ['Zooma in', 'Powiększ', 'تكبير'],
    'Zoom out': ['Zooma ut', 'Pomniejsz', 'تصغير'],
    '© OpenStreetMap-bidragsydere': ['© OpenStreetMap-bidragsgivare', '© współtwórcy OpenStreetMap', '© مساهمو OpenStreetMap']
};

const SUPPORTED_FRONTEND_LANGUAGES = ['da', 'sv', 'pl', 'ar'];
const LANGUAGE_LOCALES = {
    da: 'da-DK',
    sv: 'sv-SE',
    pl: 'pl-PL',
    ar: 'ar'
};

const translationReverseMaps = Object.fromEntries(
    SUPPORTED_FRONTEND_LANGUAGES.map(language => [language, new Map()])
);
Object.entries(DRIVER_TRANSLATIONS).forEach(([source, translations]) => {
    translations.forEach((translation, index) => {
        translationReverseMaps[SUPPORTED_FRONTEND_LANGUAGES[index + 1]].set(translation, source);
    });
});

const textNodeTranslations = new WeakMap();

const I18n = {
    language: SUPPORTED_FRONTEND_LANGUAGES.includes(localStorage.getItem('preferredLanguage'))
        ? localStorage.getItem('preferredLanguage')
        : 'da',
    explicitSelection: localStorage.getItem('languageSelectionPending') === 'true',
    // Returns the Intl locale used for dates, times, and numbers.
    get locale() {
        return LANGUAGE_LOCALES[this.language] || LANGUAGE_LOCALES.da;
    },
    // Translates exact dictionary entries while preserving surrounding whitespace.
    translate(value) {
        const text = String(value);
        const trimmed = text.trim();
        const reverseSource = SUPPORTED_FRONTEND_LANGUAGES
            .map(language => translationReverseMaps[language].get(trimmed))
            .find(Boolean);
        const source = reverseSource || trimmed;
        const translated = DRIVER_TRANSLATIONS[source]?.[SUPPORTED_FRONTEND_LANGUAGES.indexOf(this.language) - 1]
            || this.translatePattern(source);
        return text.replace(trimmed, translated);
    },
    // Translates variable route/status strings using language-specific patterns.
    translatePattern(source) {
        const translations = {
            sv: [
                [/^(\d+) cores, load (.+)$/, '$1 kärnor, belastning $2'],
                [/^(\d+) MB fri \((.+)\)$/, '$1 MB ledigt ($2)'],
                [/^(\d+) aktive forbindelser$/, '$1 aktiva anslutningar'],
                [/^(\d+)% brugt$/, '$1% använt'],
                [/^Senest opdateret: (.+)$/, 'Senast uppdaterad: $1'],
                [/^Senest opdateret kl\. (.+?)(, nøjagtighed ca\. (\d+) m)?$/, (_, time, accuracy, meters) => `Senast uppdaterad kl. ${time}${meters ? `, noggrannhet cirka ${meters} m` : ''}`],
                [/^Åbn tur #(\d+)$/, 'Öppna rutt #$1'],
                [/^Tur #(\d+) \| Dato: (.+)$/, 'Rutt #$1 | Datum: $2'],
                [/^Aktiv Tur #(\d+) \((.+)\)$/, 'Aktiv rutt #$1 ($2)'],
                [/^Plukliste · Tur #(\d+)$/, 'Plocklista · Rutt #$1'],
                [/^Stop (.+) · (.+)$/, 'Stopp $1 · $2'],
                [/^Stop (.+)$/, 'Stopp $1'],
                [/^Ordrenr: (.+)$/, 'Ordernr: $1'],
                [/^Ordre #(\d+): (.+)$/, 'Order #$1: $2'],
                [/^Status: (.+)$/, (_, status) => `Status: ${DRIVER_TRANSLATIONS[status]?.[0] || status}`],
                [/^(\d+) af (\d+) kolli scannet$/, '$1 av $2 kolli skannade']
            ],
            pl: [
                [/^(\d+) cores, load (.+)$/, '$1 rdzenie, obciążenie $2'],
                [/^(\d+) MB fri \((.+)\)$/, '$1 MB wolne ($2)'],
                [/^(\d+) aktive forbindelser$/, (_, count) => {
                    const value = Number(count);
                    const lastTwo = value % 100;
                    const lastDigit = value % 10;
                    if (value === 1) return `${count} aktywne połączenie`;
                    if (lastTwo < 12 || lastTwo > 14) {
                        if (lastDigit >= 2 && lastDigit <= 4) return `${count} aktywne połączenia`;
                    }
                    return `${count} aktywnych połączeń`;
                }],
                [/^(\d+)% brugt$/, '$1% użyto'],
                [/^Senest opdateret: (.+)$/, 'Ostatnia aktualizacja: $1'],
                [/^Senest opdateret kl\. (.+?)(, nøjagtighed ca\. (\d+) m)?$/, (_, time, accuracy, meters) => `Ostatnia aktualizacja o ${time}${meters ? `, dokładność około ${meters} m` : ''}`],
                [/^Åbn tur #(\d+)$/, 'Otwórz trasę #$1'],
                [/^Tur #(\d+) \| Dato: (.+)$/, 'Trasa #$1 | Data: $2'],
                [/^Aktiv Tur #(\d+) \((.+)\)$/, 'Aktywna trasa #$1 ($2)'],
                [/^Plukliste · Tur #(\d+)$/, 'Lista kompletacji · Trasa #$1'],
                [/^Stop (.+) · (.+)$/, 'Przystanek $1 · $2'],
                [/^Stop (.+)$/, 'Przystanek $1'],
                [/^Ordrenr: (.+)$/, 'Nr zamówienia: $1'],
                [/^Ordre #(\d+): (.+)$/, 'Zamówienie #$1: $2'],
                [/^Status: (.+)$/, (_, status) => `Status: ${DRIVER_TRANSLATIONS[status]?.[1] || status}`],
                [/^(\d+) af (\d+) kolli scannet$/, 'Zeskanowano $1 z $2 paczek']
            ],
            ar: [
                [/^(\d+) cores, load (.+)$/, '$1 نوى، الحمل $2'],
                [/^(\d+) MB fri \((.+)\)$/, '$1 MB متاح ($2)'],
                [/^(\d+) aktive forbindelser$/, '$1 اتصالات نشطة'],
                [/^(\d+)% brugt$/, '$1٪ مستخدم'],
                [/^Senest opdateret: (.+)$/, 'آخر تحديث: $1'],
                [/^Senest opdateret kl\. (.+?)(, nøjagtighed ca\. (\d+) m)?$/, (_, time, accuracy, meters) => `آخر تحديث الساعة ${time}${meters ? `، الدقة حوالي ${meters} م` : ''}`],
                [/^Åbn tur #(\d+)$/, 'فتح المسار رقم $1'],
                [/^Tur #(\d+) \| Dato: (.+)$/, 'المسار رقم $1 | التاريخ: $2'],
                [/^Aktiv Tur #(\d+) \((.+)\)$/, 'المسار النشط رقم $1 ($2)'],
                [/^Plukliste · Tur #(\d+)$/, 'قائمة التجهيز · المسار رقم $1'],
                [/^Stop (.+) · (.+)$/, 'المحطة $1 · $2'],
                [/^Stop (.+)$/, 'المحطة $1'],
                [/^Ordrenr: (.+)$/, 'رقم الطلب: $1'],
                [/^Ordre #(\d+): (.+)$/, 'الطلب رقم $1: $2'],
                [/^Status: (.+)$/, (_, status) => `الحالة: ${DRIVER_TRANSLATIONS[status]?.[2] || status}`],
                [/^(\d+) af (\d+) kolli scannet$/, 'تم مسح $1 من $2 طرود']
            ]
        };
        for (const [pattern, replacement] of translations[this.language] || []) {
            if (pattern.test(source)) return source.replace(pattern, replacement);
        }
        return source;
    },
    // Restores a text node's source text and applies the currently selected language.
    localizeNode(node) {
        const record = textNodeTranslations.get(node);
        let source = record && node.data === record.rendered
            ? record.source
            : translationReverseMaps[this.language].get(node.data.trim()) || node.data.trim();
        const rendered = this.translate(source);
        textNodeTranslations.set(node, { source, rendered });
        if (node.data !== rendered) node.data = rendered;
    },
    // Translates text nodes and common accessible/input attributes in a subtree.
    localizeElement(element) {
        if (element.nodeType === Node.TEXT_NODE) {
            this.localizeNode(element);
            return;
        }
        if (element.nodeType !== Node.ELEMENT_NODE) return;
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let textNode;
        while ((textNode = walker.nextNode())) this.localizeNode(textNode);
        ['placeholder', 'title', 'aria-label'].forEach(attribute => {
            const value = element.getAttribute(attribute);
            if (value) element.setAttribute(attribute, this.translate(value));
        });
        element.querySelectorAll('[placeholder], [title], [aria-label]').forEach(child => {
            ['placeholder', 'title', 'aria-label'].forEach(attribute => {
                const value = child.getAttribute(attribute);
                if (value) child.setAttribute(attribute, this.translate(value));
            });
        });
    },
    // Changes document language/direction, updates selectors, and optionally persists.
    setLanguage(language, { selected = false, persist = true } = {}) {
        if (!SUPPORTED_FRONTEND_LANGUAGES.includes(language)) return;
        this.language = language;
        if (persist) localStorage.setItem('preferredLanguage', language);
        if (selected) {
            this.explicitSelection = true;
            localStorage.setItem('languageSelectionPending', 'true');
        }
        document.documentElement.lang = language;
        document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
        document.title = this.translate(document.title);
        document.querySelectorAll('[data-language-selector]').forEach(selector => {
            selector.value = language;
        });
        this.localizeElement(document.body);
    }
};

window.I18n = I18n;
// Applies a language choice and persists it to the authenticated driver when available.
window.changeLanguage = async language => {
    I18n.setLanguage(language, { selected: true });
    if (typeof currentDriver === 'undefined' || !currentDriver) return;

    try {
        const response = await fetch('/api/auth/language', {
            method: 'PATCH',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ language })
        });
        if (!response.ok) throw new Error();
        currentDriver.language = language;
        localStorage.setItem('currentDriver', JSON.stringify(currentDriver));
        I18n.explicitSelection = false;
        localStorage.removeItem('languageSelectionPending');
    } catch (error) {
        alert(I18n.translate('Sprogindstillingen kunne ikke gemmes'));
    }
};
// Routes changes from either language selector through the shared persistence flow.
document.addEventListener('change', event => {
    if (event.target.matches('[data-language-selector]')) {
        window.changeLanguage(event.target.value);
    }
});
// Translates native alert messages through the active language dictionary.
window.alert = (function(originalAlert) {
    return function(message) {
        originalAlert(I18n.translate(message));
    };
})(window.alert.bind(window));

const driverTextObserver = new MutationObserver(mutations => {
    mutations.forEach(mutation => {
        if (mutation.type === 'characterData') {
            I18n.localizeNode(mutation.target);
        } else {
            mutation.addedNodes.forEach(node => I18n.localizeElement(node));
        }
    });
});
// Localizes text nodes inserted after the initial page translation pass.
driverTextObserver.observe(document.documentElement, {
    childList: true,
    characterData: true,
    subtree: true
});

document.addEventListener('DOMContentLoaded', () => I18n.setLanguage(I18n.language, { persist: false }));
