# LibraMS — Smart Library Management System (Minor Project)

A full-stack, zero-dependency Library Management web application built with a sleek dark obsidian UI, Python 3.12 REST API, and SQLite 3NF database (with automatic offline `localStorage` fallback for zero-crash college viva demos).

## Features
- **Live Dashboard & Category Chart:** Real-time KPIs for total inventory, issued copies, overdue counts, pending/collected fines, and category-wise stock breakdown.
- **Book Catalog CRUD:** Search by title, author, ISBN, or rack; filter by category and stock; add/edit books and safely block deletion of currently issued books.
- **Logical Circulation Engine (Issue & Return):**
  - Enforces stock availability (`available_copies > 0`).
  - Enforces member borrow limits (Students: `3`, Faculty: `5`, Librarian: `10`).
  - Prevents issuing duplicate active copies of the same book to one member.
  - Dynamically calculates overdue fines at **₹10 / day** past `due_date`.
  - Includes a `+5d` overdue simulation button on active loans for instant viva demonstrations.
- **Viva Role Switcher:** Switch between **Librarian**, **Student**, and **Faculty** views in one click from the top navbar.

## How to Run
Double-click `start_library.bat` or run:
```powershell
C:\Users\rockl\AppData\Local\Programs\Python\Python312\python.exe server.py
```
Then open **http://127.0.0.1:8080** in your browser.
