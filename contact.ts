export const prerender = false;

import type { APIRoute } from "astro";
import { Resend } from "resend";

const resend = new Resend(import.meta.env.RESEND_API_KEY);

const rateLimit = new Map<string, number>();
const RATE_LIMIT_WINDOW = 60 * 1000;

export const POST: APIRoute = async ({ request, clientAddress }) => {

    const ip = clientAddress || 'unknown';
    const now = Date.now();
    const lastRequest = rateLimit.get(ip);

    if (lastRequest && now - lastRequest < RATE_LIMIT_WINDOW) {
        return new Response(
            JSON.stringify({
                success: false,
                error: "Troppe richieste. Per favore riprova tra un minuto.",
            }),
            { status: 429, headers: { "Content-Type": "application/json" } }
        );
    }
    rateLimit.set(ip, now);

    let formData;
    try {
        formData = await request.formData();
    } catch (e) {
        return new Response(
            JSON.stringify({ success: false, error: "Form data non valido." }),
            { status: 400, headers: { "Content-Type": "application/json" } }
        );
    }

    const name = formData.get("name") as string;
    const email = formData.get("email") as string;
    const message = formData.get("message") as string;
    const requestType = formData.get("requestType") as string;
    const privacy = formData.get("privacy") as string;


    const company = formData.get("company") as string | null;
    const phone = formData.get("phone") as string | null;
    const role = formData.get("role") as string | null;
    const attachment = formData.get("attachment") as File | null;


    if (!name || !email || !message || !requestType || !privacy) {
        return new Response(
            JSON.stringify({ success: false, error: "Compila tutti i campi obbligatori." }),
            { status: 400, headers: { "Content-Type": "application/json" } }
        );
    }


    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        return new Response(
            JSON.stringify({ success: false, error: "Indirizzo email non valido." }),
            { status: 400, headers: { "Content-Type": "application/json" } }
        );
    }


    if (requestType === 'company' && !company) {
        return new Response(
            JSON.stringify({ success: false, error: "Il nome azienda è obbligatorio." }),
            { status: 400, headers: { "Content-Type": "application/json" } }
        );
    }


    let attachments = [];
    if (attachment && attachment.size > 0) {

        if (attachment.size > 10 * 1024 * 1024) {
            return new Response(
                JSON.stringify({ success: false, error: "Il file è troppo grande (max 10MB)." }),
                { status: 400, headers: { "Content-Type": "application/json" } }
            );
        }


        const arrayBuffer = await attachment.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        attachments.push({
            filename: attachment.name,
            content: buffer,
        });
    }


    const sanitize = (str: string | undefined | null) => str ? str.replace(/</g, "&lt;").replace(/>/g, "&gt;") : "";

    const fromEmail = import.meta.env.FROM_EMAIL;
    const toEmail = import.meta.env.TO_EMAIL;

    if (!fromEmail || !toEmail || !import.meta.env.RESEND_API_KEY) {
        return new Response(
            JSON.stringify({ success: false, error: "Errore configurazione server." }),
            { status: 500, headers: { "Content-Type": "application/json" } }
        );
    }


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

    try {
        const { error } = await resend.emails.send({
            from: fromEmail,
            to: toEmail,
            replyTo: email,
            subject: emailSubject,
            html: emailHtml,
            attachments: attachments.length > 0 ? attachments : undefined
        });

        if (error) {
            console.error("Resend Error:", error);
            return new Response(
                JSON.stringify({ success: false, error: "Errore nell'invio dell'email." }),
                { status: 500, headers: { "Content-Type": "application/json" } }
            );
        }

        return new Response(
            JSON.stringify({ success: true }),
            { status: 200, headers: { "Content-Type": "application/json" } }
        );

    } catch (e) {
        console.error("Server Error:", e);
        return new Response(
            JSON.stringify({ success: false, error: "Errore interno del server." }),
            { status: 500, headers: { "Content-Type": "application/json" } }
        );
    }
};
