import express, { Request, Response } from 'express';
import multer from 'multer';
import { Resend } from 'resend';
import cors from 'cors';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(cors({
    origin: process.env.ALLOWED_ORIGIN || '*', // Fallback for testing, but prefer env var
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type'],
}));
app.use(express.json());

// File upload configuration
const storage = multer.memoryStorage();
const upload = multer({
    storage: storage,
    limits: {
        fileSize: 10 * 1024 * 1024, // 10MB limit
    },
});

// Initialize Resend
const resend = new Resend(process.env.RESEND_API_KEY);

// Rate limiting setup
const rateLimit = new Map<string, number>();
const RATE_LIMIT_WINDOW = 60 * 1000; // 1 minute

// Helper to sanitize input
const sanitize = (str: any) => (str ? String(str).replace(/</g, "&lt;").replace(/>/g, "&gt;") : "");

// Contact Route
app.post('/contact', upload.single('attachment'), async (req: Request, res: Response) => {
    // 1. Rate Limiting
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const lastRequest = rateLimit.get(ip);

    if (lastRequest && now - lastRequest < RATE_LIMIT_WINDOW) {
        return res.status(429).json({
            success: false,
            error: "Troppe richieste. Per favore riprova tra un minuto."
        });
    }
    rateLimit.set(ip, now);

    // 2. Extract Data
    const { name, email, message, requestType, privacy, company, phone, role } = req.body;
    const file = req.file;

    // 3. Validation
    if (!name || !email || !message || !requestType || !privacy) {
        return res.status(400).json({
            success: false,
            error: "Compila tutti i campi obbligatori."
        });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        return res.status(400).json({
            success: false,
            error: "Indirizzo email non valido."
        });
    }

    if (requestType === 'company' && !company) {
        return res.status(400).json({
            success: false,
            error: "Il nome azienda è obbligatorio."
        });
    }

    // 4. Prepare Attachments
    let attachments: any[] = [];
    if (file) {
        // Multer limits check is done before this, but double check doesn't hurt if we didn't catch it
        // Note: req.file.buffer is already a Buffer
        attachments.push({
            filename: file.originalname,
            content: file.buffer,
        });
    }

    // 5. Config Check
    const fromEmail = process.env.FROM_EMAIL;
    const toEmail = process.env.TO_EMAIL;

    if (!fromEmail || !toEmail || !process.env.RESEND_API_KEY) {
        console.error("Missing env vars:", { fromEmail, toEmail, apiKey: !!process.env.RESEND_API_KEY });
        return res.status(500).json({
            success: false,
            error: "Errore configurazione server."
        });
    }

    // 6. Email Content
    let subjectPrefix = "";
    if (requestType === 'marketing') subjectPrefix = "[MARKETING]";
    else if (requestType === 'company') subjectPrefix = "[AZIENDA]";

    const emailSubject = `${subjectPrefix} Contatto da ${sanitize(name)}`;

    const emailHtml = `
    <h2>Nuovo Contatto dal Sito</h2>
    
    <h3>Dettagli Richiesta</h3>
    <ul>
      <li><strong>Tipo:</strong> ${sanitize(requestType)}</li>
      <li><strong>Nome:</strong> ${sanitize(name)}</li>
      <li><strong>Email:</strong> ${sanitize(email)}</li>
      ${phone ? `<li><strong>Telefono:</strong> ${sanitize(phone)}</li>` : ''}
      ${company ? `<li><strong>Azienda:</strong> ${sanitize(company)}</li>` : ''}
      ${role ? `<li><strong>Ruolo Candidato:</strong> ${sanitize(role)}</li>` : ''}
    </ul>

    <hr />
    
    <h3>Messaggio</h3>
    <p style="white-space: pre-wrap;">${sanitize(message)}</p>
  `;

    // 7. Send Email
    try {
        const response = await resend.emails.send({
            from: fromEmail,
            to: toEmail,
            reply_to: email,
            subject: emailSubject,
            html: emailHtml,
            attachments: attachments.length > 0 ? attachments : undefined
        } as any) as any;
        const error = response.error;

        if (error) {
            console.error("Resend Error:", error);
            return res.status(500).json({
                success: false,
                error: "Errore nell'invio dell'email."
            });
        }

        return res.status(200).json({
            success: true,
            message: "Email inviata con successo!"
        });

    } catch (e) {
        console.error("Server Error:", e);
        return res.status(500).json({
            success: false,
            error: "Errore interno del server."
        });
    }
});

// Start Server
app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
});
