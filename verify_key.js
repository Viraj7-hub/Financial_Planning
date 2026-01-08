require("dotenv").config();
const { GoogleGenerativeAI } = require("@google/generative-ai");

async function listModels() {
    try {
        // Access the API key directly if needed, but library handles it via constructor
        // Actually, listing models is done via the GoogleAIFileManager or similar in some SDKs, 
        // but the core SDK might not have a direct listModels on the client instance easily exposed 
        // without looking at the docs. 
        // However, let's try a known older model 'gemini-1.0-pro' just in case.

        // Wait, let's try to just print the error details more clearly if possible.
        // But first, let's try 'gemini-1.5-flash-latest' or just 'gemini-1.0-pro'.

        const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
        // trying a very standard model
        const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash-latest" });

        console.log("Testing with gemini-1.5-flash-latest...");
        const result = await model.generateContent("Hello");
        const response = await result.response;
        console.log("Success:", response.text());

    } catch (error) {
        console.error("Error:", error.message);
    }
}

listModels();
