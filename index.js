require("dotenv").config();
const express = require("express");
const { GoogleGenerativeAI } = require("@google/generative-ai");
const app = express();
const path = require("path");
const mysql = require("mysql2");
const bcrypt = require("bcrypt");
const session = require("express-session");

// Initialize Gemini
// Note: Ensure GEMINI_API_KEY is set in your .env file
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "API_KEY_MISSING");
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

app.use(
    session({
        secret: "your-secret-key", // Replace with a secure key
        resave: false,
        saveUninitialized: false,
        cookie: { secure: false }, // Changed to false for localhost HTTP
    })
);

const connection = mysql.createConnection({
    host: "localhost",
    user: "root",
    database: "resume_project_data",
    password: "viraj@smart7"
});

const requireAuth = (req, res, next) => {
    if (!req.session.userEmail) {
        return res.status(401).json({ error: "Unauthorized" });
    }
    next();
};
app.use(express.urlencoded({ extended: true }));  // for form data
app.use(express.json());  // for JSON data

connection.connect((err) => {
    if (err) {
        console.error("Error connecting to database:", err);
        return;
    }
    console.log("Connected to database");
});

let port = 3000;

app.set("view engine", "ejs");

// Serve static files (like signup.html, CSS, etc.)
app.use(express.static(path.join(__dirname)));

// Routes for serving pages
app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "signup.html"));
});

app.get("/login", (req, res) => {
    res.sendFile(path.join(__dirname, "login.html"));
});

app.post("/signup", async (req, res) => {
    const { fullName, email, password } = req.body;

    // Basic validation
    if (!fullName || !email || !password) {
        return res.status(400).json({ error: "All fields are required." });
    }

    try {
        // Check if email already exists
        const checkQuery = "SELECT * FROM sign_up_info WHERE email = ?";
        connection.query(checkQuery, [email], async (err, results) => {
            if (err) {
                console.error(err);
                return res.status(500).json({ error: "Database error" });
            }
            if (results.length > 0) {
                return res.status(409).json({ error: "Email already in use." });
            }
            // Hash password (increased salt for security)
            const hashedPassword = await bcrypt.hash(password, 10);
            // Corrected INSERT query
            const insertQuery = "INSERT INTO sign_up_info (name, email, password) VALUES (?, ?, ?)";
            connection.query(insertQuery, [fullName, email, hashedPassword], (err, result) => {
                if (err) {
                    console.error("Error inserting data:", err);
                    return res.status(500).json({ error: "Database error" });
                }
                res.status(201).json({ message: "User created successfully" });
            });
        });
    } 
    catch (error) {
        console.error(error);
        res.status(500).json({ error: "Server error" });
    }
});

// Modified login route to handle both JSON and form data, and respond with JSON
app.post("/login", async (req, res) => {
    const { email, password } = req.body;

    // Validate input
    if (!email || !password) {
        return res.status(400).json({ error: "All fields required" });
    }

    try {
        // Query database
        const checkQuery = "SELECT * FROM sign_up_info WHERE email = ?";
        connection.query(checkQuery, [email], async (err, results) => {
            if (err) {
                console.error("Database error:", err);
                return res.status(500).json({ error: "Database error" });
            }
            if (results.length === 0) {
                return res.status(401).json({ error: "Invalid email or password" });
            }

            const user = results[0];
            // Compare password
            const match = await bcrypt.compare(password, user.password);
            if (!match) {
                return res.status(401).json({ error: "Invalid email or password" });
            }

            // Store email in session
            req.session.userEmail = email;

            // Send JSON response instead of redirect
            res.status(200).json({
                success: true,
                message: "Login successful",
                redirect: "/home"
            });
        });
    } catch (error) {
        console.error("Unexpected error:", error);
        if (!res.headersSent) {
            res.status(500).json({ error: "Server error" });
        }
    }
});

// Helper function to get expenses from all months
const getAllExpenses = async (email) => {
    const months = [
        'january', 'february', 'march', 'april', 'may', 'june',
        'july', 'august', 'september', 'october', 'november', 'december'
    ];

    let allExpenses = [];

    for (const month of months) {
        try {
            const query = `SELECT category, amount, date_key FROM expenses_${month} WHERE email = ?`;
            const [results] = await connection.promise().query(query, [email]);
            if (results.length > 0) {
                allExpenses = allExpenses.concat(results.map(r => ({ ...r, month })));
            }
        } catch (err) {
            // Ignore errors if table doesn't exist or other issues, just continue
            // console.log(`No data or error for ${month}:`, err.message);
        }
    }
    return allExpenses;
};

app.post("/api/chat", requireAuth, async (req, res) => {
    const { message } = req.body;
    const userEmail = req.session.userEmail;

    if (!message) {
        return res.status(400).json({ error: "Message is required" });
    }

    try {
        const expenses = await getAllExpenses(userEmail);

        // Prepare context for AI
        // Limit context size if necessary, but for now pass all
        const expenseSummary = expenses.length > 0
            ? expenses.map(e => `${e.date_key} (${e.month}): ${e.category} - $${e.amount}`).join('\n')
            : "No expenses recorded yet.";

        const prompt = `
        You are a helpful financial assistant named "Money Saver AI".
        
        Here is the user's expense data:
        ---
        ${expenseSummary}
        ---

        User's message: "${message}"

        Instructions:
        1. Answer the user's question based strictly on the provided data.
        2. If they ask for advice, provide specific, actionable tips based on their actual spending patterns (e.g., if they spend a lot on food, suggest meal prep).
        3. Be concise, friendly, and encouraging.
        4. Use Markdown for formatting (e.g., **bold** for amounts or categories).
        5. If the answer cannot be derived from the data, politely say so.
        `;

        if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === "YOUR_API_KEY_HERE") {
            return res.json({ response: "I'm currently offline (API Key missing or invalid). Please check the server configuration." });
        }

        const result = await model.generateContent(prompt);
        const response = await result.response;
        const text = response.text();

        res.json({ response: text });

    } catch (error) {
        console.error("Chat error:", error);
        res.status(500).json({ error: "Failed to process chat request" });
    }
});

app.get("/expenses/december", requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, "monthly_expenditure_december.html"), (err) => {
        if (err) {
            console.error("Error serving monthly_expenditure_december.html:", err);
            res.status(404).json({ error: "Page not found" });
        }
    });
});

app.get("/monthly_expenditure_december", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const dateKey = req.query.date;
    try {
        let expensesByDate = {};
        let monthlyTotal = 0;
        if (dateKey) {
            if (!dateKey.match(/^2025-12-\d{2}$/)) {
                return res.status(400).json({ error: "Invalid date format" });
            }
            const dailyExpensesQuery = `
      SELECT category, amount 
      FROM expenses_december
      WHERE email = ? AND date_key = ?
    `;
            const monthlyQuery = `
      SELECT SUM(amount) AS monthlyTotal 
      FROM expenses_december
      WHERE email = ? AND date_key LIKE '2025-12-%'
    `;
            const [dailyResults] = await connection.promise().query(dailyExpensesQuery, [userEmail, dateKey]);
            const [monthlyResult] = await connection.promise().query(monthlyQuery, [userEmail]);

            const expenses = dailyResults.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
            const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            const monthlyTotal = parseFloat(monthlyResult[0].monthlyTotal) || 0;

            return res.json({
                expenses,
                dailyTotal,
                monthlyTotal
            });
        } else {
            const allExpensesQuery = `
      SELECT date_key, category, amount 
      FROM expenses_december
      WHERE email = ? AND date_key LIKE '2025-12-%'
    `;
            const [results] = await connection.promise().query(allExpensesQuery, [userEmail]);

            let expensesByDate = {};
            let monthlyTotal = 0;

            results.forEach((row) => {
                if (!expensesByDate[row.date_key]) {
                    expensesByDate[row.date_key] = [];
                }
                expensesByDate[row.date_key].push({ category: row.category, amount: parseFloat(row.amount) });
                monthlyTotal += parseFloat(row.amount);
            });

            return res.json({
                expensesByDate,
                monthlyTotal
            });
        }
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});
// the route that gets the information for the month of November
app.post("/monthly_expenditure_december", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const { category, amount, dateKey } = req.body;

    const validCategories = ["Housing", "Groceries", "Transportation", "Shopping", "Personal & Lifestyle", "Other"];
    if (!validCategories.includes(category) || isNaN(amount) || amount <= 0 || !dateKey || !dateKey.match(/^2025-12-\d{2}$/)) {
        return res.status(400).json({ error: "Invalid input" });
    }

    try {
        const insertQuery = `
          INSERT INTO expenses_december (email, date_key, category, amount) 
          VALUES (?, ?, ?, ?)
        `;
        await connection.promise().query(insertQuery, [userEmail, dateKey, category, amount]);

        const combinedQuery = `
  SELECT category, amount, 
         (SELECT SUM(amount) FROM expenses_december WHERE email = ? AND date_key LIKE '2025-12-%') AS monthlyTotal
  FROM expenses_december
  WHERE email = ? AND date_key = ?
`;
        const [results] = await connection.promise().query(combinedQuery, [userEmail, userEmail, dateKey]);

        const expenses = results.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
        const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
        const monthlyTotal = parseFloat(results[0]?.monthlyTotal) || 0;
        res.json({
            success: true,
            expenses,
            dailyTotal,
            monthlyTotal
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});

app.get("/expenses/november", requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, "monthly_expenditure_november.html"), (err) => {
        if (err) {
            console.error("Error serving monthly_expenditure_november.html:", err);
            res.status(404).json({ error: "Page not found" });
        }
    });
});

app.get("/monthly_expenditure_november", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const dateKey = req.query.date;
    try {
        let expensesByDate = {};
        let monthlyTotal = 0;
        if (dateKey) {
            if (!dateKey.match(/^2025-11-\d{2}$/)) {
                return res.status(400).json({ error: "Invalid date format" });
            }
            const dailyExpensesQuery = `
      SELECT category, amount 
      FROM expenses_november
      WHERE email = ? AND date_key = ?
    `;
            const monthlyQuery = `
      SELECT SUM(amount) AS monthlyTotal 
      FROM expenses_november
      WHERE email = ? AND date_key LIKE '2025-11-%'
    `;
            const [dailyResults] = await connection.promise().query(dailyExpensesQuery, [userEmail, dateKey]);
            const [monthlyResult] = await connection.promise().query(monthlyQuery, [userEmail]);

            const expenses = dailyResults.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
            const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            const monthlyTotal = parseFloat(monthlyResult[0].monthlyTotal) || 0;

            return res.json({
                expenses,
                dailyTotal,
                monthlyTotal
            });
        } else {
            const allExpensesQuery = `
      SELECT date_key, category, amount 
      FROM expenses_november
      WHERE email = ? AND date_key LIKE '2025-11-%'
    `;
            const [results] = await connection.promise().query(allExpensesQuery, [userEmail]);

            let expensesByDate = {};
            let monthlyTotal = 0;

            results.forEach((row) => {
                if (!expensesByDate[row.date_key]) {
                    expensesByDate[row.date_key] = [];
                }
                expensesByDate[row.date_key].push({ category: row.category, amount: parseFloat(row.amount) });
                monthlyTotal += parseFloat(row.amount);
            });

            return res.json({
                expensesByDate,
                monthlyTotal
            });
        }
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});
// the route that gets the information for the month of November
app.post("/monthly_expenditure_november", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const { category, amount, dateKey } = req.body;

    const validCategories = ["Housing", "Groceries", "Transportation", "Shopping", "Personal & Lifestyle", "Other"];
    if (!validCategories.includes(category) || isNaN(amount) || amount <= 0 || !dateKey || !dateKey.match(/^2025-11-\d{2}$/)) {
        return res.status(400).json({ error: "Invalid input" });
    }

    try {
        const insertQuery = `
          INSERT INTO expenses_november (email, date_key, category, amount) 
          VALUES (?, ?, ?, ?)
        `;
        await connection.promise().query(insertQuery, [userEmail, dateKey, category, amount]);

        const combinedQuery = `
  SELECT category, amount, 
         (SELECT SUM(amount) FROM expenses_november WHERE email = ? AND date_key LIKE '2025-11-%') AS monthlyTotal
  FROM expenses_november
  WHERE email = ? AND date_key = ?
`;
        const [results] = await connection.promise().query(combinedQuery, [userEmail, userEmail, dateKey]);

        const expenses = results.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
        const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
        const monthlyTotal = parseFloat(results[0]?.monthlyTotal) || 0;
        res.json({
            success: true,
            expenses,
            dailyTotal,
            monthlyTotal
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});

app.get("/expenses/october", requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, "monthly_expenditure_october.html"), (err) => {
        if (err) {
            console.error("Error serving monthly_expenditure_october.html:", err);
            res.status(404).json({ error: "Page not found" });
        }
    });
});

app.get("/monthly_expenditure_october", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const dateKey = req.query.date;
    try {
        let expensesByDate = {};
        let monthlyTotal = 0;
        if (dateKey) {
            if (!dateKey.match(/^2025-10-\d{2}$/)) {
                return res.status(400).json({ error: "Invalid date format" });
            }
            const dailyExpensesQuery = `
      SELECT category, amount 
      FROM expenses_october
      WHERE email = ? AND date_key = ?
    `;
            const monthlyQuery = `
      SELECT SUM(amount) AS monthlyTotal 
      FROM expenses_october
      WHERE email = ? AND date_key LIKE '2025-10-%'
    `;
            const [dailyResults] = await connection.promise().query(dailyExpensesQuery, [userEmail, dateKey]);
            const [monthlyResult] = await connection.promise().query(monthlyQuery, [userEmail]);

            const expenses = dailyResults.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
            const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            const monthlyTotal = parseFloat(monthlyResult[0].monthlyTotal) || 0;

            return res.json({
                expenses,
                dailyTotal,
                monthlyTotal
            });
        } else {
            const allExpensesQuery = `
      SELECT date_key, category, amount 
      FROM expenses_october
      WHERE email = ? AND date_key LIKE '2025-10-%'
    `;
            const [results] = await connection.promise().query(allExpensesQuery, [userEmail]);

            let expensesByDate = {};
            let monthlyTotal = 0;

            results.forEach((row) => {
                if (!expensesByDate[row.date_key]) {
                    expensesByDate[row.date_key] = [];
                }
                expensesByDate[row.date_key].push({ category: row.category, amount: parseFloat(row.amount) });
                monthlyTotal += parseFloat(row.amount);
            });

            return res.json({
                expensesByDate,
                monthlyTotal
            });
        }
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});
// the route that gets the information for the month of August
app.post("/monthly_expenditure_october", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const { category, amount, dateKey } = req.body;

    const validCategories = ["Housing", "Groceries", "Transportation", "Shopping", "Personal & Lifestyle", "Other"];
    if (!validCategories.includes(category) || isNaN(amount) || amount <= 0 || !dateKey || !dateKey.match(/^2025-10-\d{2}$/)) {
        return res.status(400).json({ error: "Invalid input" });
    }

    try {
        const insertQuery = `
          INSERT INTO expenses_october (email, date_key, category, amount) 
          VALUES (?, ?, ?, ?)
        `;
        await connection.promise().query(insertQuery, [userEmail, dateKey, category, amount]);

        const combinedQuery = `
  SELECT category, amount, 
         (SELECT SUM(amount) FROM expenses_october WHERE email = ? AND date_key LIKE '2025-10-%') AS monthlyTotal
  FROM expenses_october
  WHERE email = ? AND date_key = ?
`;
        const [results] = await connection.promise().query(combinedQuery, [userEmail, userEmail, dateKey]);

        const expenses = results.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
        const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
        const monthlyTotal = parseFloat(results[0]?.monthlyTotal) || 0;
        res.json({
            success: true,
            expenses,
            dailyTotal,
            monthlyTotal
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});

app.get("/expenses/september", requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, "monthly_expenditure_september.html"), (err) => {
        if (err) {
            console.error("Error serving monthly_expenditure_september.html:", err);
            res.status(404).json({ error: "Page not found" });
        }
    });
});

app.get("/monthly_expenditure_september", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const dateKey = req.query.date;
    try {
        let expensesByDate = {};
        let monthlyTotal = 0;
        if (dateKey) {
            if (!dateKey.match(/^2025-9-\d{2}$/)) {
                return res.status(400).json({ error: "Invalid date format" });
            }
            const dailyExpensesQuery = `
      SELECT category, amount 
      FROM expenses_september
      WHERE email = ? AND date_key = ?
    `;
            const monthlyQuery = `
      SELECT SUM(amount) AS monthlyTotal 
      FROM expenses_september
      WHERE email = ? AND date_key LIKE '2025-9-%'
    `;
            const [dailyResults] = await connection.promise().query(dailyExpensesQuery, [userEmail, dateKey]);
            const [monthlyResult] = await connection.promise().query(monthlyQuery, [userEmail]);

            const expenses = dailyResults.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
            const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            const monthlyTotal = parseFloat(monthlyResult[0].monthlyTotal) || 0;

            return res.json({
                expenses,
                dailyTotal,
                monthlyTotal
            });
        } else {
            const allExpensesQuery = `
      SELECT date_key, category, amount 
      FROM expenses_september
      WHERE email = ? AND date_key LIKE '2025-9-%'
    `;
            const [results] = await connection.promise().query(allExpensesQuery, [userEmail]);

            let expensesByDate = {};
            let monthlyTotal = 0;

            results.forEach((row) => {
                if (!expensesByDate[row.date_key]) {
                    expensesByDate[row.date_key] = [];
                }
                expensesByDate[row.date_key].push({ category: row.category, amount: parseFloat(row.amount) });
                monthlyTotal += parseFloat(row.amount);
            });

            return res.json({
                expensesByDate,
                monthlyTotal
            });
        }
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});
// the route that gets the information for the month of August
app.post("/monthly_expenditure_september", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const { category, amount, dateKey } = req.body;

    const validCategories = ["Housing", "Groceries", "Transportation", "Shopping", "Personal & Lifestyle", "Other"];
    if (!validCategories.includes(category) || isNaN(amount) || amount <= 0 || !dateKey || !dateKey.match(/^2025-9-\d{2}$/)) {
        return res.status(400).json({ error: "Invalid input" });
    }

    try {
        const insertQuery = `
          INSERT INTO expenses_september (email, date_key, category, amount) 
          VALUES (?, ?, ?, ?)
        `;
        await connection.promise().query(insertQuery, [userEmail, dateKey, category, amount]);

        const combinedQuery = `
  SELECT category, amount, 
         (SELECT SUM(amount) FROM expenses_september WHERE email = ? AND date_key LIKE '2025-9-%') AS monthlyTotal
  FROM expenses_september
  WHERE email = ? AND date_key = ?
`;
        const [results] = await connection.promise().query(combinedQuery, [userEmail, userEmail, dateKey]);

        const expenses = results.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
        const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
        const monthlyTotal = parseFloat(results[0]?.monthlyTotal) || 0;
        res.json({
            success: true,
            expenses,
            dailyTotal,
            monthlyTotal
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});


app.get("/expenses/august", requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, "monthly_expenditure_august.html"), (err) => {
        if (err) {
            console.error("Error serving monthly_expenditure_august.html:", err);
            res.status(404).json({ error: "Page not found" });
        }
    });
});

app.get("/monthly_expenditure_august", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const dateKey = req.query.date;
    try {
        let expensesByDate = {};
        let monthlyTotal = 0;
        if (dateKey) {
            if (!dateKey.match(/^2025-8-\d{2}$/)) {
                return res.status(400).json({ error: "Invalid date format" });
            }
            const dailyExpensesQuery = `
      SELECT category, amount 
      FROM expenses_august
      WHERE email = ? AND date_key = ?
    `;
            const monthlyQuery = `
      SELECT SUM(amount) AS monthlyTotal 
      FROM expenses_august
      WHERE email = ? AND date_key LIKE '2025-8-%'
    `;
            const [dailyResults] = await connection.promise().query(dailyExpensesQuery, [userEmail, dateKey]);
            const [monthlyResult] = await connection.promise().query(monthlyQuery, [userEmail]);

            const expenses = dailyResults.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
            const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            const monthlyTotal = parseFloat(monthlyResult[0].monthlyTotal) || 0;

            return res.json({
                expenses,
                dailyTotal,
                monthlyTotal
            });
        } else {
            const allExpensesQuery = `
      SELECT date_key, category, amount 
      FROM expenses_august
      WHERE email = ? AND date_key LIKE '2025-8-%'
    `;
            const [results] = await connection.promise().query(allExpensesQuery, [userEmail]);

            let expensesByDate = {};
            let monthlyTotal = 0;

            results.forEach((row) => {
                if (!expensesByDate[row.date_key]) {
                    expensesByDate[row.date_key] = [];
                }
                expensesByDate[row.date_key].push({ category: row.category, amount: parseFloat(row.amount) });
                monthlyTotal += parseFloat(row.amount);
            });

            return res.json({
                expensesByDate,
                monthlyTotal
            });
        }
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});
// the route that gets the information for the month of August
app.post("/monthly_expenditure_august", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const { category, amount, dateKey } = req.body;

    const validCategories = ["Housing", "Groceries", "Transportation", "Shopping", "Personal & Lifestyle", "Other"];
    if (!validCategories.includes(category) || isNaN(amount) || amount <= 0 || !dateKey || !dateKey.match(/^2025-8-\d{2}$/)) {
        return res.status(400).json({ error: "Invalid input" });
    }

    try {
        const insertQuery = `
          INSERT INTO expenses_august (email, date_key, category, amount) 
          VALUES (?, ?, ?, ?)
        `;
        await connection.promise().query(insertQuery, [userEmail, dateKey, category, amount]);

        const combinedQuery = `
  SELECT category, amount, 
         (SELECT SUM(amount) FROM expenses_august WHERE email = ? AND date_key LIKE '2025-8-%') AS monthlyTotal
  FROM expenses_august
  WHERE email = ? AND date_key = ?
`;
        const [results] = await connection.promise().query(combinedQuery, [userEmail, userEmail, dateKey]);

        const expenses = results.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
        const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
        const monthlyTotal = parseFloat(results[0]?.monthlyTotal) || 0;
        res.json({
            success: true,
            expenses,
            dailyTotal,
            monthlyTotal
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});


app.get("/expenses/july", requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, "monthly_expenditure_july.html"), (err) => {
        if (err) {
            console.error("Error serving monthly_expenditure_july.html:", err);
            res.status(404).json({ error: "Page not found" });
        }
    });
});

app.get("/monthly_expenditure_july", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const dateKey = req.query.date;
    try {
        let expensesByDate = {};
        let monthlyTotal = 0;
        if (dateKey) {
            if (!dateKey.match(/^2025-7-\d{2}$/)) {
                return res.status(400).json({ error: "Invalid date format" });
            }
            const dailyExpensesQuery = `
      SELECT category, amount 
      FROM expenses_july
      WHERE email = ? AND date_key = ?
    `;
            const monthlyQuery = `
      SELECT SUM(amount) AS monthlyTotal 
      FROM expenses_july
      WHERE email = ? AND date_key LIKE '2025-7-%'
    `;
            const [dailyResults] = await connection.promise().query(dailyExpensesQuery, [userEmail, dateKey]);
            const [monthlyResult] = await connection.promise().query(monthlyQuery, [userEmail]);

            const expenses = dailyResults.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
            const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            const monthlyTotal = parseFloat(monthlyResult[0].monthlyTotal) || 0;

            return res.json({
                expenses,
                dailyTotal,
                monthlyTotal
            });
        } else {
            const allExpensesQuery = `
      SELECT date_key, category, amount 
      FROM expenses_july
      WHERE email = ? AND date_key LIKE '2025-7-%'
    `;
            const [results] = await connection.promise().query(allExpensesQuery, [userEmail]);

            let expensesByDate = {};
            let monthlyTotal = 0;

            results.forEach((row) => {
                if (!expensesByDate[row.date_key]) {
                    expensesByDate[row.date_key] = [];
                }
                expensesByDate[row.date_key].push({ category: row.category, amount: parseFloat(row.amount) });
                monthlyTotal += parseFloat(row.amount);
            });

            return res.json({
                expensesByDate,
                monthlyTotal
            });
        }
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});
// the route that gets the information for the month of July
app.post("/monthly_expenditure_july", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const { category, amount, dateKey } = req.body;

    const validCategories = ["Housing", "Groceries", "Transportation", "Shopping", "Other"];
    if (!validCategories.includes(category) || isNaN(amount) || amount <= 0 || !dateKey || !dateKey.match(/^2025-7-\d{2}$/)) {
        return res.status(400).json({ error: "Invalid input" });
    }

    try {
        const insertQuery = `
          INSERT INTO expenses_july (email, date_key, category, amount) 
          VALUES (?, ?, ?, ?)
        `;
        await connection.promise().query(insertQuery, [userEmail, dateKey, category, amount]);

        const combinedQuery = `
  SELECT category, amount, 
         (SELECT SUM(amount) FROM expenses_july WHERE email = ? AND date_key LIKE '2025-7-%') AS monthlyTotal
  FROM expenses_july
  WHERE email = ? AND date_key = ?
`;
        const [results] = await connection.promise().query(combinedQuery, [userEmail, userEmail, dateKey]);

        const expenses = results.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
        const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
        const monthlyTotal = parseFloat(results[0]?.monthlyTotal) || 0;
        res.json({
            success: true,
            expenses,
            dailyTotal,
            monthlyTotal
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});

app.get("/expenses/june", requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, "monthly_expenditure_june.html"), (err) => {
        if (err) {
            console.error("Error serving monthly_expenditure_june.html:", err);
            res.status(404).json({ error: "Page not found" });
        }
    });
});

app.get("/monthly_expenditure_june", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const dateKey = req.query.date;
    try {
        let expensesByDate = {};
        let monthlyTotal = 0;
        if (dateKey) {
            if (!dateKey.match(/^2025-6-\d{2}$/)) {
                return res.status(400).json({ error: "Invalid date format" });
            }
            const dailyExpensesQuery = `
      SELECT category, amount 
      FROM expenses_june
      WHERE email = ? AND date_key = ?
    `;
            const monthlyQuery = `
      SELECT SUM(amount) AS monthlyTotal 
      FROM expenses_june
      WHERE email = ? AND date_key LIKE '2025-6-%'
    `;
            const [dailyResults] = await connection.promise().query(dailyExpensesQuery, [userEmail, dateKey]);
            const [monthlyResult] = await connection.promise().query(monthlyQuery, [userEmail]);

            const expenses = dailyResults.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
            const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            const monthlyTotal = parseFloat(monthlyResult[0].monthlyTotal) || 0;

            return res.json({
                expenses,
                dailyTotal,
                monthlyTotal
            });
        } else {
            const allExpensesQuery = `
      SELECT date_key, category, amount 
      FROM expenses_june
      WHERE email = ? AND date_key LIKE '2025-6-%'
    `;
            const [results] = await connection.promise().query(allExpensesQuery, [userEmail]);

            let expensesByDate = {};
            let monthlyTotal = 0;

            results.forEach((row) => {
                if (!expensesByDate[row.date_key]) {
                    expensesByDate[row.date_key] = [];
                }
                expensesByDate[row.date_key].push({ category: row.category, amount: parseFloat(row.amount) });
                monthlyTotal += parseFloat(row.amount);
            });

            return res.json({
                expensesByDate,
                monthlyTotal
            });
        }
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});
// the route that gets the information for the month of March
app.post("/monthly_expenditure_june", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const { category, amount, dateKey } = req.body;

    const validCategories = ["Housing", "Groceries", "Transportation", "Shopping", "Other"];
    if (!validCategories.includes(category) || isNaN(amount) || amount <= 0 || !dateKey || !dateKey.match(/^2025-6-\d{2}$/)) {
        return res.status(400).json({ error: "Invalid input" });
    }

    try {
        const insertQuery = `
          INSERT INTO expenses_june (email, date_key, category, amount) 
          VALUES (?, ?, ?, ?)
        `;
        await connection.promise().query(insertQuery, [userEmail, dateKey, category, amount]);

        const combinedQuery = `
  SELECT category, amount, 
         (SELECT SUM(amount) FROM expenses_june WHERE email = ? AND date_key LIKE '2025-6-%') AS monthlyTotal
  FROM expenses_june
  WHERE email = ? AND date_key = ?
`;
        const [results] = await connection.promise().query(combinedQuery, [userEmail, userEmail, dateKey]);

        const expenses = results.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
        const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
        const monthlyTotal = parseFloat(results[0]?.monthlyTotal) || 0;
        res.json({
            success: true,
            expenses,
            dailyTotal,
            monthlyTotal
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});


app.get("/expenses/may", requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, "monthly_expenditure_may.html"), (err) => {
        if (err) {
            console.error("Error serving monthly_expenditure_may.html:", err);
            res.status(404).json({ error: "Page not found" });
        }
    });
});

app.get("/monthly_expenditure_may", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const dateKey = req.query.date;
    try {
        let expensesByDate = {};
        let monthlyTotal = 0;
        if (dateKey) {
            if (!dateKey.match(/^2025-5-\d{2}$/)) {
                return res.status(400).json({ error: "Invalid date format" });
            }
            const dailyExpensesQuery = `
      SELECT category, amount 
      FROM expenses_may
      WHERE email = ? AND date_key = ?
    `;
            const monthlyQuery = `
      SELECT SUM(amount) AS monthlyTotal 
      FROM expenses_may
      WHERE email = ? AND date_key LIKE '2025-5-%'
    `;
            const [dailyResults] = await connection.promise().query(dailyExpensesQuery, [userEmail, dateKey]);
            const [monthlyResult] = await connection.promise().query(monthlyQuery, [userEmail]);

            const expenses = dailyResults.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
            const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            const monthlyTotal = parseFloat(monthlyResult[0].monthlyTotal) || 0;

            return res.json({
                expenses,
                dailyTotal,
                monthlyTotal
            });
        } else {
            const allExpensesQuery = `
      SELECT date_key, category, amount 
      FROM expenses_may
      WHERE email = ? AND date_key LIKE '2025-5-%'
    `;
            const [results] = await connection.promise().query(allExpensesQuery, [userEmail]);

            let expensesByDate = {};
            let monthlyTotal = 0;

            results.forEach((row) => {
                if (!expensesByDate[row.date_key]) {
                    expensesByDate[row.date_key] = [];
                }
                expensesByDate[row.date_key].push({ category: row.category, amount: parseFloat(row.amount) });
                monthlyTotal += parseFloat(row.amount);
            });

            return res.json({
                expensesByDate,
                monthlyTotal
            });
        }
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});
// the route that gets the information for the month of March
app.post("/monthly_expenditure_may", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const { category, amount, dateKey } = req.body;

    const validCategories = ["Housing", "Groceries", "Transportation", "Shopping", "Other"];
    if (!validCategories.includes(category) || isNaN(amount) || amount <= 0 || !dateKey || !dateKey.match(/^2025-5-\d{2}$/)) {
        return res.status(400).json({ error: "Invalid input" });
    }

    try {
        const insertQuery = `
          INSERT INTO expenses_may (email, date_key, category, amount) 
          VALUES (?, ?, ?, ?)
        `;
        await connection.promise().query(insertQuery, [userEmail, dateKey, category, amount]);

        const combinedQuery = `
  SELECT category, amount, 
         (SELECT SUM(amount) FROM expenses_may WHERE email = ? AND date_key LIKE '2025-5-%') AS monthlyTotal
  FROM expenses_may
  WHERE email = ? AND date_key = ?
`;
        const [results] = await connection.promise().query(combinedQuery, [userEmail, userEmail, dateKey]);

        const expenses = results.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
        const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
        const monthlyTotal = parseFloat(results[0]?.monthlyTotal) || 0;
        res.json({
            success: true,
            expenses,
            dailyTotal,
            monthlyTotal
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});

app.get("/expenses/april", requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, "monthly_expenditure_april.html"), (err) => {
        if (err) {
            console.error("Error serving monthly_expenditure_april.html:", err);
            res.status(404).json({ error: "Page not found" });
        }
    });
});

app.get("/monthly_expenditure_april", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const dateKey = req.query.date;
    try {
        let expensesByDate = {};
        let monthlyTotal = 0;
        if (dateKey) {
            if (!dateKey.match(/^2025-4-\d{2}$/)) {
                return res.status(400).json({ error: "Invalid date format" });
            }
            const dailyExpensesQuery = `
      SELECT category, amount 
      FROM expenses_april
      WHERE email = ? AND date_key = ?
    `;
            const monthlyQuery = `
      SELECT SUM(amount) AS monthlyTotal 
      FROM expenses_april
      WHERE email = ? AND date_key LIKE '2025-4-%'
    `;
            const [dailyResults] = await connection.promise().query(dailyExpensesQuery, [userEmail, dateKey]);
            const [monthlyResult] = await connection.promise().query(monthlyQuery, [userEmail]);

            const expenses = dailyResults.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
            const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            const monthlyTotal = parseFloat(monthlyResult[0].monthlyTotal) || 0;

            return res.json({
                expenses,
                dailyTotal,
                monthlyTotal
            });
        } else {
            const allExpensesQuery = `
      SELECT date_key, category, amount 
      FROM expenses_april
      WHERE email = ? AND date_key LIKE '2025-4-%'
    `;
            const [results] = await connection.promise().query(allExpensesQuery, [userEmail]);

            let expensesByDate = {};
            let monthlyTotal = 0;

            results.forEach((row) => {
                if (!expensesByDate[row.date_key]) {
                    expensesByDate[row.date_key] = [];
                }
                expensesByDate[row.date_key].push({ category: row.category, amount: parseFloat(row.amount) });
                monthlyTotal += parseFloat(row.amount);
            });

            return res.json({
                expensesByDate,
                monthlyTotal
            });
        }
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});
// the route that gets the information for the month of March
app.post("/monthly_expenditure_april", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const { category, amount, dateKey } = req.body;

    const validCategories = ["Housing", "Groceries", "Transportation", "Shopping", "Other"];
    if (!validCategories.includes(category) || isNaN(amount) || amount <= 0 || !dateKey || !dateKey.match(/^2025-4-\d{2}$/)) {
        return res.status(400).json({ error: "Invalid input" });
    }

    try {
        const insertQuery = `
          INSERT INTO expenses_april (email, date_key, category, amount) 
          VALUES (?, ?, ?, ?)
        `;
        await connection.promise().query(insertQuery, [userEmail, dateKey, category, amount]);

        const combinedQuery = `
  SELECT category, amount, 
         (SELECT SUM(amount) FROM expenses_april WHERE email = ? AND date_key LIKE '2025-4-%') AS monthlyTotal
  FROM expenses_april
  WHERE email = ? AND date_key = ?
`;
        const [results] = await connection.promise().query(combinedQuery, [userEmail, userEmail, dateKey]);

        const expenses = results.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
        const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
        const monthlyTotal = parseFloat(results[0]?.monthlyTotal) || 0;
        res.json({
            success: true,
            expenses,
            dailyTotal,
            monthlyTotal
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});


app.get("/expenses/march", requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, "monthly_expenditure_march.html"), (err) => {
        if (err) {
            console.error("Error serving monthly_expenditure_march.html:", err);
            res.status(404).json({ error: "Page not found" });
        }
    });
});

app.get("/monthly_expenditure_march", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const dateKey = req.query.date;
    try {
        let expensesByDate = {};
        let monthlyTotal = 0;
        if (dateKey) {
            if (!dateKey.match(/^2025-3-\d{2}$/)) {
                return res.status(400).json({ error: "Invalid date format" });
            }
            const dailyExpensesQuery = `
      SELECT category, amount 
      FROM expenses_march
      WHERE email = ? AND date_key = ?
    `;
            const monthlyQuery = `
      SELECT SUM(amount) AS monthlyTotal 
      FROM expenses_march
      WHERE email = ? AND date_key LIKE '2025-3-%'
    `;
            const [dailyResults] = await connection.promise().query(dailyExpensesQuery, [userEmail, dateKey]);
            const [monthlyResult] = await connection.promise().query(monthlyQuery, [userEmail]);

            const expenses = dailyResults.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
            const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            const monthlyTotal = parseFloat(monthlyResult[0].monthlyTotal) || 0;

            return res.json({
                expenses,
                dailyTotal,
                monthlyTotal
            });
        } else {
            const allExpensesQuery = `
      SELECT date_key, category, amount 
      FROM expenses_march
      WHERE email = ? AND date_key LIKE '2025-3-%'
    `;
            const [results] = await connection.promise().query(allExpensesQuery, [userEmail]);

            let expensesByDate = {};
            let monthlyTotal = 0;

            results.forEach((row) => {
                if (!expensesByDate[row.date_key]) {
                    expensesByDate[row.date_key] = [];
                }
                expensesByDate[row.date_key].push({ category: row.category, amount: parseFloat(row.amount) });
                monthlyTotal += parseFloat(row.amount);
            });

            return res.json({
                expensesByDate,
                monthlyTotal
            });
        }
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});
// the route that gets the information for the month of March
app.post("/monthly_expenditure_march", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const { category, amount, dateKey } = req.body;

    const validCategories = ["Housing", "Groceries", "Transportation", "Shopping", "Other"];
    if (!validCategories.includes(category) || isNaN(amount) || amount <= 0 || !dateKey || !dateKey.match(/^2025-3-\d{2}$/)) {
        return res.status(400).json({ error: "Invalid input" });
    }

    try {
        const insertQuery = `
          INSERT INTO expenses_march (email, date_key, category, amount) 
          VALUES (?, ?, ?, ?)
        `;
        await connection.promise().query(insertQuery, [userEmail, dateKey, category, amount]);

        const combinedQuery = `
  SELECT category, amount, 
         (SELECT SUM(amount) FROM expenses_march WHERE email = ? AND date_key LIKE '2025-3-%') AS monthlyTotal
  FROM expenses_march
  WHERE email = ? AND date_key = ?
`;
        const [results] = await connection.promise().query(combinedQuery, [userEmail, userEmail, dateKey]);

        const expenses = results.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
        const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
        const monthlyTotal = parseFloat(results[0]?.monthlyTotal) || 0;
        res.json({
            success: true,
            expenses,
            dailyTotal,
            monthlyTotal
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});

app.get("/expenses/february", requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, "monthly_expenditure_february.html"), (err) => {
        if (err) {
            console.error("Error serving monthly_expenditure_february.html:", err);
            res.status(404).json({ error: "Page not found" });
        }
    });
});

app.get("/monthly_expenditure_february", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const dateKey = req.query.date;
    try {
        let expensesByDate = {};
        let monthlyTotal = 0;
        if (dateKey) {
            if (!dateKey.match(/^2025-2-\d{2}$/)) {
                return res.status(400).json({ error: "Invalid date format" });
            }
            const dailyExpensesQuery = `
      SELECT category, amount 
      FROM expenses_february
      WHERE email = ? AND date_key = ?
    `;
            const monthlyQuery = `
      SELECT SUM(amount) AS monthlyTotal 
      FROM expenses_february
      WHERE email = ? AND date_key LIKE '2025-2-%'
    `;
            const [dailyResults] = await connection.promise().query(dailyExpensesQuery, [userEmail, dateKey]);
            const [monthlyResult] = await connection.promise().query(monthlyQuery, [userEmail]);

            const expenses = dailyResults.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
            const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            const monthlyTotal = parseFloat(monthlyResult[0].monthlyTotal) || 0;

            return res.json({
                expenses,
                dailyTotal,
                monthlyTotal
            });
        } else {
            const allExpensesQuery = `
      SELECT date_key, category, amount 
      FROM expenses_february
      WHERE email = ? AND date_key LIKE '2025-2-%'
    `;
            const [results] = await connection.promise().query(allExpensesQuery, [userEmail]);

            let expensesByDate = {};
            let monthlyTotal = 0;

            results.forEach((row) => {
                if (!expensesByDate[row.date_key]) {
                    expensesByDate[row.date_key] = [];
                }
                expensesByDate[row.date_key].push({ category: row.category, amount: parseFloat(row.amount) });
                monthlyTotal += parseFloat(row.amount);
            });

            return res.json({
                expensesByDate,
                monthlyTotal
            });
        }
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});
// the route that gets the information for the month of February
app.post("/monthly_expenditure_february", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const { category, amount, dateKey } = req.body;

    const validCategories = ["Housing", "Groceries", "Transportation", "Shopping", "Other"];
    if (!validCategories.includes(category) || isNaN(amount) || amount <= 0 || !dateKey || !dateKey.match(/^2025-2-\d{2}$/)) {
        return res.status(400).json({ error: "Invalid input" });
    }

    try {
        const insertQuery = `
          INSERT INTO expenses_february (email, date_key, category, amount) 
          VALUES (?, ?, ?, ?)
        `;
        await connection.promise().query(insertQuery, [userEmail, dateKey, category, amount]);

        const combinedQuery = `
  SELECT category, amount, 
         (SELECT SUM(amount) FROM expenses_february WHERE email = ? AND date_key LIKE '2025-2-%') AS monthlyTotal
  FROM expenses_february
  WHERE email = ? AND date_key = ?
`;
        const [results] = await connection.promise().query(combinedQuery, [userEmail, userEmail, dateKey]);

        const expenses = results.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
        const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
        const monthlyTotal = parseFloat(results[0]?.monthlyTotal) || 0;
        res.json({
            success: true,
            expenses,
            dailyTotal,
            monthlyTotal
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});

app.get("/expenses/january", requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, "monthly_expenditure_january.html"), (err) => {
        if (err) {
            console.error("Error serving monthly_expenditure_january.html:", err);
            res.status(404).json({ error: "Page not found" });
        }
    });
});

app.get("/monthly_expenditure_january", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const dateKey = req.query.date;
    try {
        let expensesByDate = {};
        let monthlyTotal = 0;
        if (dateKey) {
            if (!dateKey.match(/^2025-1-\d{2}$/)) {
                return res.status(400).json({ error: "Invalid date format" });
            }
            const dailyExpensesQuery = `
      SELECT category, amount 
      FROM expenses_january
      WHERE email = ? AND date_key = ?
    `;
            const monthlyQuery = `
      SELECT SUM(amount) AS monthlyTotal 
      FROM expenses_january
      WHERE email = ? AND date_key LIKE '2025-1-%'
    `;
            const [dailyResults] = await connection.promise().query(dailyExpensesQuery, [userEmail, dateKey]);
            const [monthlyResult] = await connection.promise().query(monthlyQuery, [userEmail]);

            const expenses = dailyResults.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
            const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
            const monthlyTotal = parseFloat(monthlyResult[0].monthlyTotal) || 0;

            return res.json({
                expenses,
                dailyTotal,
                monthlyTotal
            });
        } else {
            const allExpensesQuery = `
      SELECT date_key, category, amount 
      FROM expenses_january
      WHERE email = ? AND date_key LIKE '2025-1-%'
    `;
            const [results] = await connection.promise().query(allExpensesQuery, [userEmail]);

            let expensesByDate = {};
            let monthlyTotal = 0;

            results.forEach((row) => {
                if (!expensesByDate[row.date_key]) {
                    expensesByDate[row.date_key] = [];
                }
                expensesByDate[row.date_key].push({ category: row.category, amount: parseFloat(row.amount) });
                monthlyTotal += parseFloat(row.amount);
            });

            return res.json({
                expensesByDate,
                monthlyTotal
            });
        }
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});
// the route that gets the information for the month of January
app.post("/monthly_expenditure_january", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const { category, amount, dateKey } = req.body;

    const validCategories = ["Housing", "Groceries", "Transportation", "Shopping", "Other"];
    if (!validCategories.includes(category) || isNaN(amount) || amount <= 0 || !dateKey || !dateKey.match(/^2025-1-\d{2}$/)) {
        return res.status(400).json({ error: "Invalid input" });
    }

    try {
        const insertQuery = `
          INSERT INTO expenses_january (email, date_key, category, amount) 
          VALUES (?, ?, ?, ?)
        `;
        await connection.promise().query(insertQuery, [userEmail, dateKey, category, amount]);

        const combinedQuery = `
  SELECT category, amount, 
         (SELECT SUM(amount) FROM expenses_january WHERE email = ? AND date_key LIKE '2025-1-%') AS monthlyTotal
  FROM expenses_january
  WHERE email = ? AND date_key = ?
`;
        const [results] = await connection.promise().query(combinedQuery, [userEmail, userEmail, dateKey]);

        const expenses = results.map(row => ({ category: row.category, amount: parseFloat(row.amount) }));
        const dailyTotal = expenses.reduce((sum, exp) => sum + exp.amount, 0);
        const monthlyTotal = parseFloat(results[0]?.monthlyTotal) || 0;
        res.json({
            success: true,
            expenses,
            dailyTotal,
            monthlyTotal
        });
    } catch (error) {
        console.error("Database error:", error.message);
        res.status(500).json({ error: `Server error: ${error.message}` });
    }
});


app.get("/api/annual_expenditure", requireAuth, async (req, res) => {
    const userEmail = req.session.userEmail;
    const months = [
        "january", "february", "march", "april", "may", "june",
        "july", "august", "september", "october", "november", "december"
    ];

    try {
        const promises = months.map(month => {
            const query = `SELECT SUM(amount) AS total FROM expenses_${month} WHERE email = ? AND date_key LIKE '2025-${months.indexOf(month) + 1}-%'`;
            return connection.promise().query(query, [userEmail])
                .then(([results]) => ({ month, total: parseFloat(results[0].total) || 0 }))
                .catch(err => {
                    console.error(`Error fetching data for ${month}:`, err);
                    return { month, total: 0 };
                });
        });

        const results = await Promise.all(promises);
        const annualData = results.reduce((acc, { month, total }) => {
            acc[month] = total;
            return acc;
        }, {});

        res.json(annualData);
    } catch (error) {
        console.error("Error fetching annual expenditure:", error);
        res.status(500).json({ error: "Server error" });
    }
});


if (require.main === module) {
    app.listen(port, () => {
        console.log(`App is listening to port ${port}`);
    });
}

module.exports = app;