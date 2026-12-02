import json
import mimetypes
import os
import sqlite3
from datetime import date, datetime, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

BASE_DIR = Path(__file__).resolve().parent
FRONTEND_DIR = BASE_DIR / "frontend"
DB_PATH = BASE_DIR / "database" / "library.db"
SCHEMA_PATH = BASE_DIR / "database" / "schema.sql"
FINE_PER_DAY = 10  # Rs. 10 per overdue day


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db(force_reset=False):
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    if force_reset and DB_PATH.exists():
        DB_PATH.unlink()

    with get_conn() as conn:
        schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
        conn.executescript(schema_sql)

        count = conn.execute("SELECT COUNT(*) FROM books").fetchone()[0]
        if count == 0:
            seed_db(conn)


def seed_db(conn):
    books = [
        ("978-0132350884", "Clean Code", "Robert C. Martin", "Computer Science", "Rack CS-01", 5, 4, 2008),
        ("978-0262033848", "Introduction to Algorithms", "Thomas H. Cormen", "Computer Science", "Rack CS-02", 4, 2, 2022),
        ("978-0201633610", "Design Patterns", "Erich Gamma et al.", "Computer Science", "Rack CS-03", 3, 3, 1994),
        ("978-1492040347", "Designing Data-Intensive Applications", "Martin Kleppmann", "Computer Science", "Rack CS-04", 4, 3, 2017),
        ("978-0131103627", "The C Programming Language", "Kernighan & Ritchie", "Computer Science", "Rack CS-05", 6, 5, 1988),
        ("978-0387985091", "Linear Algebra Done Right", "Sheldon Axler", "Mathematics", "Rack MA-01", 3, 3, 2015),
        ("978-0691156668", "Discrete Mathematics & Applications", "Kenneth H. Rosen", "Mathematics", "Rack MA-02", 4, 3, 2019),
        ("978-0140449136", "The Odyssey", "Homer", "Literature", "Rack LT-01", 3, 3, 2003),
        ("978-0062316097", "Sapiens: A Brief History", "Yuval Noah Harari", "History", "Rack HS-01", 4, 4, 2015),
        ("978-0804139298", "Zero to One", "Peter Thiel", "Business", "Rack BS-01", 3, 2, 2014),
    ]
    conn.executemany(
        """
        INSERT INTO books (isbn, title, author, category, rack_location, total_copies, available_copies, published_year)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        books,
    )

    members = [
        ("LIB-ADM-01", "Lakshya Shukla", "lakshya.admin@campus.edu", "librarian", "Central Library", 10, "active"),
        ("LIB-STU-101", "Aarav Sharma", "aarav.sharma@campus.edu", "student", "BCA 5th Sem", 3, "active"),
        ("LIB-STU-102", "Priya Verma", "priya.verma@campus.edu", "student", "BCA 5th Sem", 3, "active"),
        ("LIB-FAC-201", "Dr. Nihal Kumar", "nihal.kumar@campus.edu", "faculty", "School of IT", 5, "active"),
    ]
    conn.executemany(
        """
        INSERT INTO members (member_code, name, email, role, department, max_books, status)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        members,
    )

    today = date.today()
    loans = [
        # Active on-time loan (Book 1 -> Aarav)
        (1, 2, (today - timedelta(days=4)).isoformat(), (today + timedelta(days=10)).isoformat(), None, 0, 0, "issued", "Lakshya Shukla"),
        # Active OVERDUE loan (Book 2 -> Aarav, 5 days overdue -> Rs 50 fine)
        (2, 2, (today - timedelta(days=19)).isoformat(), (today - timedelta(days=5)).isoformat(), None, 0, 0, "issued", "Lakshya Shukla"),
        # Active OVERDUE loan (Book 4 -> Priya, 3 days overdue -> Rs 30 fine)
        (4, 3, (today - timedelta(days=17)).isoformat(), (today - timedelta(days=3)).isoformat(), None, 0, 0, "issued", "Lakshya Shukla"),
        # Active on-time loan (Book 2 -> Dr. Nihal)
        (2, 4, (today - timedelta(days=2)).isoformat(), (today + timedelta(days=28)).isoformat(), None, 0, 0, "issued", "Lakshya Shukla"),
        # Active on-time loan (Book 5 -> Priya)
        (5, 3, (today - timedelta(days=1)).isoformat(), (today + timedelta(days=13)).isoformat(), None, 0, 0, "issued", "Lakshya Shukla"),
        # Active on-time loan (Book 7 -> Dr. Nihal)
        (7, 4, (today - timedelta(days=6)).isoformat(), (today + timedelta(days=24)).isoformat(), None, 0, 0, "issued", "Lakshya Shukla"),
        # Active on-time loan (Book 10 -> Priya)
        (10, 3, (today - timedelta(days=5)).isoformat(), (today + timedelta(days=9)).isoformat(), None, 0, 0, "issued", "Lakshya Shukla"),
        # Returned loan with paid fine
        (3, 2, (today - timedelta(days=25)).isoformat(), (today - timedelta(days=11)).isoformat(), (today - timedelta(days=9)).isoformat(), 20, 1, "returned", "Lakshya Shukla"),
        # Returned on-time loan
        (8, 3, (today - timedelta(days=20)).isoformat(), (today - timedelta(days=6)).isoformat(), (today - timedelta(days=8)).isoformat(), 0, 1, "returned", "Lakshya Shukla"),
    ]
    conn.executemany(
        """
        INSERT INTO loans (book_id, member_id, issue_date, due_date, return_date, fine_amount, fine_paid, status, issued_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        loans,
    )
    conn.commit()


def compute_loan_view(row):
    today = date.today()
    due = date.fromisoformat(row["due_date"])
    if row["status"] == "issued":
        overdue_days = max(0, (today - due).days)
        dynamic_fine = overdue_days * FINE_PER_DAY
        is_overdue = overdue_days > 0
    else:
        ret = date.fromisoformat(row["return_date"]) if row["return_date"] else today
        overdue_days = max(0, (ret - due).days)
        dynamic_fine = row["fine_amount"]
        is_overdue = False

    return {
        "id": row["id"],
        "book_id": row["book_id"],
        "member_id": row["member_id"],
        "book_title": row["book_title"],
        "book_isbn": row["book_isbn"],
        "book_category": row["book_category"],
        "member_name": row["member_name"],
        "member_code": row["member_code"],
        "member_role": row["member_role"],
        "issue_date": row["issue_date"],
        "due_date": row["due_date"],
        "return_date": row["return_date"],
        "fine_amount": dynamic_fine,
        "fine_paid": bool(row["fine_paid"]),
        "status": row["status"],
        "is_overdue": is_overdue,
        "overdue_days": overdue_days,
        "issued_by": row["issued_by"],
    }


def get_full_state():
    with get_conn() as conn:
        books = [dict(r) for r in conn.execute("SELECT * FROM books ORDER BY id DESC").fetchall()]
        members_raw = [dict(r) for r in conn.execute("SELECT * FROM members ORDER BY id ASC").fetchall()]
        loan_rows = conn.execute(
            """
            SELECT l.*,
                   b.title AS book_title, b.isbn AS book_isbn, b.category AS book_category,
                   m.name AS member_name, m.member_code AS member_code, m.role AS member_role
            FROM loans l
            JOIN books b ON b.id = l.book_id
            JOIN members m ON m.id = l.member_id
            ORDER BY l.id DESC
            """
        ).fetchall()

        loans = [compute_loan_view(r) for r in loan_rows]

        # Enrich members with active borrowed count and pending fines
        members = []
        for m in members_raw:
            active_count = sum(1 for l in loans if l["member_id"] == m["id"] and l["status"] == "issued")
            pending_fine = sum(l["fine_amount"] for l in loans if l["member_id"] == m["id"] and l["status"] == "issued" and l["fine_amount"] > 0)
            paid_fine = sum(l["fine_amount"] for l in loans if l["member_id"] == m["id"] and l["status"] == "returned" and l["fine_paid"])
            m["active_borrowed"] = active_count
            m["pending_fine"] = pending_fine
            m["paid_fine"] = paid_fine
            members.append(m)

        total_titles = len(books)
        total_copies = sum(b["total_copies"] for b in books)
        available_copies = sum(b["available_copies"] for b in books)
        issued_count = sum(1 for l in loans if l["status"] == "issued")
        overdue_count = sum(1 for l in loans if l["status"] == "issued" and l["is_overdue"])
        pending_fines = sum(l["fine_amount"] for l in loans if l["status"] == "issued" and l["fine_amount"] > 0)
        collected_fines = sum(l["fine_amount"] for l in loans if l["status"] == "returned" and l["fine_paid"])

        # Category breakdown for chart
        cat_map = {}
        for b in books:
            cat = b["category"]
            if cat not in cat_map:
                cat_map[cat] = {"category": cat, "total": 0, "available": 0, "issued": 0}
            cat_map[cat]["total"] += b["total_copies"]
            cat_map[cat]["available"] += b["available_copies"]
            cat_map[cat]["issued"] += b["total_copies"] - b["available_copies"]

        return {
            "kpis": {
                "total_titles": total_titles,
                "total_copies": total_copies,
                "available_copies": available_copies,
                "issued_count": issued_count,
                "overdue_count": overdue_count,
                "pending_fines": pending_fines,
                "collected_fines": collected_fines,
                "active_members": len([m for m in members if m["status"] == "active"]),
                "fine_rate_per_day": FINE_PER_DAY,
            },
            "categories": list(cat_map.values()),
            "books": books,
            "members": members,
            "loans": loans,
        }


class LibraryHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(FRONTEND_DIR), **kwargs)

    def log_message(self, format, *args):
        # Clean concise server logs
        print(f"[LibraMS] {self.address_string()} - {format % args}")

    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get("Content-Length", 0))
        if length == 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw)

    def do_OPTIONS(self):
        self.send_json(204, {})

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/health":
            return self.send_json(200, {"status": "ok", "service": "LibraMS API", "database": "sqlite3"})

        if path == "/api/state":
            return self.send_json(200, get_full_state())

        if path == "/" or path == "":
            self.path = "/index.html"

        # Serve static files from frontend/
        target = FRONTEND_DIR / self.path.lstrip("/")
        if not target.exists() or target.is_dir():
            self.path = "/index.html"
        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            data = self.read_json()
        except Exception:
            return self.send_json(400, {"error": "Invalid JSON body"})

        if path == "/api/books":
            return self.handle_add_book(data)
        if path == "/api/members":
            return self.handle_add_member(data)
        if path == "/api/loans/issue":
            return self.handle_issue_loan(data)
        if path.startswith("/api/loans/") and path.endswith("/return"):
            loan_id = path.split("/")[3]
            return self.handle_return_loan(loan_id)
        if path.startswith("/api/loans/") and path.endswith("/simulate-overdue"):
            loan_id = path.split("/")[3]
            return self.handle_simulate_overdue(loan_id)
        if path == "/api/reset":
            init_db(force_reset=True)
            return self.send_json(200, {"message": "Demo library data reset successfully", "state": get_full_state()})

        return self.send_json(404, {"error": "Endpoint not found"})

    def do_PUT(self):
        parsed = urlparse(self.path)
        path = parsed.path
        try:
            data = self.read_json()
        except Exception:
            return self.send_json(400, {"error": "Invalid JSON body"})

        if path.startswith("/api/books/"):
            book_id = path.split("/")[3]
            return self.handle_update_book(book_id, data)

        return self.send_json(404, {"error": "Endpoint not found"})

    def do_DELETE(self):
        parsed = urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/books/"):
            book_id = path.split("/")[3]
            return self.handle_delete_book(book_id)
        return self.send_json(404, {"error": "Endpoint not found"})

    def handle_add_book(self, data):
        required = ["isbn", "title", "author", "category", "total_copies"]
        for f in required:
            if not str(data.get(f, "")).strip():
                return self.send_json(400, {"error": f"Field '{f}' is required."})

        try:
            total = int(data["total_copies"])
            if total < 1:
                raise ValueError()
        except ValueError:
            return self.send_json(400, {"error": "Total copies must be at least 1."})

        year = int(data.get("published_year") or 2024)
        rack = str(data.get("rack_location") or "Rack GEN-01").strip()

        try:
            with get_conn() as conn:
                conn.execute(
                    """
                    INSERT INTO books (isbn, title, author, category, rack_location, total_copies, available_copies, published_year)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (data["isbn"].strip(), data["title"].strip(), data["author"].strip(), data["category"].strip(), rack, total, total, year),
                )
                conn.commit()
            return self.send_json(201, {"message": "Book added to catalog.", "state": get_full_state()})
        except sqlite3.IntegrityError:
            return self.send_json(409, {"error": "A book with this ISBN already exists."})

    def handle_update_book(self, book_id, data):
        with get_conn() as conn:
            book = conn.execute("SELECT * FROM books WHERE id = ?", (book_id,)).fetchone()
            if not book:
                return self.send_json(404, {"error": "Book not found."})

            issued_now = book["total_copies"] - book["available_copies"]
            new_total = int(data.get("total_copies", book["total_copies"]))
            if new_total < issued_now:
                return self.send_json(400, {"error": f"Cannot reduce total copies below currently issued count ({issued_now})."})

            new_available = new_total - issued_now
            conn.execute(
                """
                UPDATE books
                SET title = ?, author = ?, category = ?, rack_location = ?, total_copies = ?, available_copies = ?, published_year = ?
                WHERE id = ?
                """,
                (
                    data.get("title", book["title"]).strip(),
                    data.get("author", book["author"]).strip(),
                    data.get("category", book["category"]).strip(),
                    data.get("rack_location", book["rack_location"]).strip(),
                    new_total,
                    new_available,
                    int(data.get("published_year", book["published_year"])),
                    book_id,
                ),
            )
            conn.commit()
        return self.send_json(200, {"message": "Book updated.", "state": get_full_state()})

    def handle_delete_book(self, book_id):
        with get_conn() as conn:
            active = conn.execute("SELECT COUNT(*) FROM loans WHERE book_id = ? AND status = 'issued'", (book_id,)).fetchone()[0]
            if active > 0:
                return self.send_json(400, {"error": f"Cannot delete book while {active} copy/copies are currently issued."})
            cur = conn.execute("DELETE FROM books WHERE id = ?", (book_id,))
            conn.commit()
            if cur.rowcount == 0:
                return self.send_json(404, {"error": "Book not found."})
        return self.send_json(200, {"message": "Book removed from catalog.", "state": get_full_state()})

    def handle_add_member(self, data):
        for f in ["name", "email", "role", "department"]:
            if not str(data.get(f, "")).strip():
                return self.send_json(400, {"error": f"Field '{f}' is required."})

        role = data["role"].strip().lower()
        if role not in ("student", "faculty", "librarian"):
            return self.send_json(400, {"error": "Invalid role."})

        max_books = 5 if role == "faculty" else (10 if role == "librarian" else 3)
        prefix = "LIB-FAC" if role == "faculty" else ("LIB-ADM" if role == "librarian" else "LIB-STU")

        with get_conn() as conn:
            next_num = conn.execute("SELECT COALESCE(MAX(id), 0) + 101 FROM members").fetchone()[0]
            code = f"{prefix}-{next_num}"
            try:
                conn.execute(
                    """
                    INSERT INTO members (member_code, name, email, role, department, max_books, status)
                    VALUES (?, ?, ?, ?, ?, ?, 'active')
                    """,
                    (code, data["name"].strip(), data["email"].strip().lower(), role, data["department"].strip(), max_books),
                )
                conn.commit()
            except sqlite3.IntegrityError:
                return self.send_json(409, {"error": "A member with this email already exists."})
        return self.send_json(201, {"message": f"Member registered ({code}).", "state": get_full_state()})

    def handle_issue_loan(self, data):
        book_id = data.get("book_id")
        member_id = data.get("member_id")
        days = int(data.get("days", 14))
        issued_by = str(data.get("issued_by") or "Librarian").strip()

        if not book_id or not member_id:
            return self.send_json(400, {"error": "Both book and member must be selected."})
        if days < 1 or days > 60:
            return self.send_json(400, {"error": "Loan duration must be between 1 and 60 days."})

        with get_conn() as conn:
            book = conn.execute("SELECT * FROM books WHERE id = ?", (book_id,)).fetchone()
            if not book:
                return self.send_json(404, {"error": "Selected book not found."})
            if book["available_copies"] <= 0:
                return self.send_json(400, {"error": f"No available copies of '{book['title']}' in stock."})

            member = conn.execute("SELECT * FROM members WHERE id = ?", (member_id,)).fetchone()
            if not member:
                return self.send_json(404, {"error": "Selected member not found."})
            if member["status"] != "active":
                return self.send_json(400, {"error": "Member account is suspended."})

            active_loans = conn.execute(
                "SELECT book_id FROM loans WHERE member_id = ? AND status = 'issued'", (member_id,)
            ).fetchall()

            if len(active_loans) >= member["max_books"]:
                return self.send_json(400, {"error": f"{member['name']} has reached the borrow limit ({member['max_books']} books)."})

            if any(r["book_id"] == int(book_id) for r in active_loans):
                return self.send_json(400, {"error": f"{member['name']} already holds an active copy of '{book['title']}'."})

            today = date.today()
            due = today + timedelta(days=days)

            conn.execute(
                """
                INSERT INTO loans (book_id, member_id, issue_date, due_date, return_date, fine_amount, fine_paid, status, issued_by)
                VALUES (?, ?, ?, ?, NULL, 0, 0, 'issued', ?)
                """,
                (book_id, member_id, today.isoformat(), due.isoformat(), issued_by),
            )
            conn.execute("UPDATE books SET available_copies = available_copies - 1 WHERE id = ?", (book_id,))
            conn.commit()

        return self.send_json(201, {"message": f"Issued '{book['title']}' to {member['name']} (Due {due.isoformat()}).", "state": get_full_state()})

    def handle_return_loan(self, loan_id):
        with get_conn() as conn:
            loan = conn.execute("SELECT * FROM loans WHERE id = ?", (loan_id,)).fetchone()
            if not loan:
                return self.send_json(404, {"error": "Loan record not found."})
            if loan["status"] == "returned":
                return self.send_json(400, {"error": "Book was already returned."})

            today = date.today()
            due = date.fromisoformat(loan["due_date"])
            overdue_days = max(0, (today - due).days)
            fine = overdue_days * FINE_PER_DAY

            conn.execute(
                """
                UPDATE loans
                SET status = 'returned', return_date = ?, fine_amount = ?, fine_paid = 1
                WHERE id = ?
                """,
                (today.isoformat(), fine, loan_id),
            )
            conn.execute("UPDATE books SET available_copies = MIN(total_copies, available_copies + 1) WHERE id = ?", (loan["book_id"],))
            conn.commit()

        msg = f"Book returned. Fine settled: Rs.{fine}." if fine > 0 else "Book returned on time with Rs.0 fine."
        return self.send_json(200, {"message": msg, "state": get_full_state()})

    def handle_simulate_overdue(self, loan_id):
        with get_conn() as conn:
            loan = conn.execute("SELECT * FROM loans WHERE id = ?", (loan_id,)).fetchone()
            if not loan or loan["status"] != "issued":
                return self.send_json(400, {"error": "Only active loans can be simulated overdue."})
            new_due = (date.fromisoformat(loan["due_date"]) - timedelta(days=5)).isoformat()
            new_issue = (date.fromisoformat(loan["issue_date"]) - timedelta(days=5)).isoformat()
            conn.execute("UPDATE loans SET due_date = ?, issue_date = ? WHERE id = ?", (new_due, new_issue, loan_id))
            conn.commit()
        return self.send_json(200, {"message": "Simulated +5 days elapsed (overdue fine updated).", "state": get_full_state()})


def main():
    init_db(force_reset=False)
    port = int(os.environ.get("PORT", 8080))
    server = ThreadingHTTPServer(("127.0.0.1", port), LibraryHandler)
    print(f"LibraMS Server running at http://127.0.0.1:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down LibraMS server.")
        server.server_close()


if __name__ == "__main__":
    main()
