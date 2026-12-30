# Domek

Aplikacja do zarządzania domem: wywozy śmieci i szamba, kalendarz wydarzeń, rachunki do zapłaty, zużycie prądu i lista zakupów.

- Jeden plik `index.html` (HTML + CSS + JS, bez budowania), hostowany na GitHub Pages.
- Wspólne dane i logowanie: Supabase (tabela `domek_docs`, dostęp tylko dla e-maili z tabeli `domek_members`, pilnuje tego RLS).
- Klucz w kodzie to publiczny klucz „publishable” Supabase. Jest bezpieczny do pokazania, bo dane chroni logowanie.
- Nowa osoba: zakłada konto w aplikacji, a jej e-mail trzeba dopisać do `domek_members`.
- Eksport przypomnień do kalendarza w formacie `.ics`.

Klucza API PLK nie trzymamy w repozytorium.

## Testy strony

`tests/strona.mjs` otwiera prawdziwy `index.html` w Chromium na czterech rozmiarach ekranu (telefon, tablet, komputer, duży ekran), ze zmyślonymi danymi zamiast Supabase, pogody i pociągów. Sprawdza logowanie, wszystkie zakładki, ich wyrównanie i najważniejsze przyciski.

- Uruchamia się sam przy każdym pull requeście (`.github/workflows/strona.yml`). Scalaj dopiero, gdy jest zielony.
- Lokalnie: `npm i --no-save playwright@1.63.0 && npx playwright install chromium && node tests/strona.mjs`. Można podać fragment nazwy testu, np. `node tests/strona.mjs "telefon: zakupy"`.
- Nowa funkcja na stronie: dopisz do niej test. Nowy adres zewnętrzny trzeba dodać do atrap w tym pliku, inaczej test zgłosi „nieznany adres”.
