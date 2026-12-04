# Domek

Aplikacja do zarządzania domem: wywozy śmieci i szamba, kalendarz wydarzeń, rachunki do zapłaty i lista zakupów.

- Jeden plik `index.html` (HTML + CSS + JS, bez budowania), hostowany na GitHub Pages.
- Wspólne dane i logowanie: Supabase (tabela `domek_docs`, dostęp tylko dla e-maili z tabeli `domek_members`, pilnuje tego RLS).
- Klucz w kodzie to publiczny klucz „publishable” Supabase. Jest bezpieczny do pokazania, bo dane chroni logowanie.
- Nowa osoba: zakłada konto w aplikacji, a jej e-mail trzeba dopisać do `domek_members`.
- Eksport przypomnień do kalendarza w formacie `.ics`.

Klucza API PLK nie trzymamy w repozytorium.
