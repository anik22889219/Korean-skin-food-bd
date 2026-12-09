import { db, sanitizeForFirestore } from './firebase';
import { collection, doc, setDoc, getDoc } from 'firebase/firestore';
import { themeService } from './themeService';

export interface ChatMessage {
  id: string;
  text: string;
  sender: 'user' | 'bot';
  timestamp: string;
}

export interface OrderState {
  products: { id: string; name: string; price: number; quantity: number }[];
  phone: string;
  address: string;
  isConfirmed: boolean;
}

/**
 * Sends conversation messages to the server chatbot API
 */
export async function sendChatbotMessage(messages: ChatMessage[]): Promise<{ reply: string; orderState: OrderState }> {
  const emptyOrderState: OrderState = {
    products: [],
    phone: "",
    address: "",
    isConfirmed: false
  };

  try {
    const payload = JSON.stringify({
      messages: messages.map(m => ({
        sender: m.sender,
        text: m.text
      }))
    });

    const executeRequest = () =>
      fetch("/api/chatbot", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: payload
      });

    let response = await executeRequest();
    let contentType = response.headers.get("content-type") || "";

    // Retry once if a transient HTML page (e.g., server restart or proxy refresh) was returned
    if (!contentType.includes("application/json")) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      response = await executeRequest();
      contentType = response.headers.get("content-type") || "";
    }

    if (!contentType.includes("application/json")) {
      console.warn(`[ChatbotService] Non-JSON response (${response.status}) from /api/chatbot`);
      return {
        reply: "এই মুহূর্তে অ্যাসিস্ট্যান্ট সার্ভিসটি সাময়িকভাবে পাওয়া যাচ্ছে না। অনুগ্রহ করে পেজটি রিফ্রেশ করে আবার চেষ্টা করুন বা সরাসরি আমাদের হোয়াটসঅ্যাপে নক করুন! 🌸",
        orderState: emptyOrderState
      };
    }

    const data = await response.json();

    if (!response.ok || data?.error) {
      console.warn("[ChatbotService] Chatbot API notice:", data?.error || response.status);
      return {
        reply: data?.error || "আমি দুঃখিত, এই মুহূর্তে উত্তর দিতে একটু সমস্যা হচ্ছে। অনুগ্রহ করে একটু পর আবার চেষ্টা করুন বা সরাসরি আমাদের হোয়াটসঅ্যাপে নক করুন! 🌸",
        orderState: emptyOrderState
      };
    }

    if (typeof data?.reply !== "string" || !data.reply.trim()) {
      return {
        reply: "আমি দুঃখিত, বার্তাটি সঠিকভাবে প্রসেস করা যায়নি। অনুগ্রহ করে আবার লিখুন! 🌸",
        orderState: emptyOrderState
      };
    }

    return {
      reply: data.reply,
      orderState: {
        products: Array.isArray(data?.orderState?.products) ? data.orderState.products : [],
        phone: typeof data?.orderState?.phone === "string" ? data.orderState.phone : "",
        address: typeof data?.orderState?.address === "string" ? data.orderState.address : "",
        isConfirmed: Boolean(data?.orderState?.isConfirmed)
      }
    };
  } catch (error) {
    console.warn("[ChatbotService] Request failed:", error instanceof Error ? error.message : error);
    return {
      reply: "আমি দুঃখিত, আমার সিস্টেমে কিছু সমস্যা হচ্ছে। অনুগ্রহ করে একটু পর আবার চেষ্টা করুন বা সরাসরি আমাদের হোয়াটসঅ্যাপে নক করুন! 🌸",
      orderState: emptyOrderState
    };
  }
}

/**
 * Generates a clean conversation summary based on chat history and recommended products
 */
export function generateConversationSummary(messages: ChatMessage[], orderState: OrderState): string {
  const userMessages = messages.filter(m => m.sender === 'user').map(m => m.text.toLowerCase());
  const concerns: string[] = [];
  if (userMessages.some(m => m.includes('oily') || m.includes('তৈলাক্ত') || m.includes('তেলতেলে'))) concerns.push('Oily skin');
  if (userMessages.some(m => m.includes('dry') || m.includes('শুষ্ক') || m.includes('খসখসে'))) concerns.push('Dry skin');
  if (userMessages.some(m => m.includes('acne') || m.includes('ব্রণ') || m.includes('ব্রন'))) concerns.push('Acne-prone');
  if (userMessages.some(m => m.includes('sensitive') || m.includes('সংবেদনশীল'))) concerns.push('Sensitive skin');
  if (userMessages.some(m => m.includes('glow') || m.includes('উজ্জ্বল') || m.includes('গ্লো'))) concerns.push('Glowing skin');
  if (userMessages.some(m => m.includes('pigmentation') || m.includes('মেছতা') || m.includes('দাগ'))) concerns.push('Pigmentation');

  const productsText = orderState.products.map(p => p.name).join(', ');

  let summary = "Discussed skincare routine.";
  if (concerns.length > 0) {
    summary += ` Customer has ${concerns.join(', ')}.`;
  } else {
    summary += " Customer asked about general skincare.";
  }
  if (productsText) {
    summary += ` Recommended: ${productsText}.`;
  } else {
    summary += " Explored various K-Beauty product recommendations.";
  }
  return summary;
}

/**
 * Saves a lead or draft order to Firestore with status 'sent_to_whatsapp' to both draft_orders and chat_leads collections
 */
export async function saveLeadToFirestore(orderState: OrderState, messages: ChatMessage[] = []): Promise<any> {
  try {
    const leadId = "LEAD-" + Math.floor(100000 + Math.random() * 900000);
    
    const itemsSubtotal = orderState.products.reduce((acc, p) => acc + (p.price * p.quantity), 0);
    // Standard flat delivery charge
    const deliveryCharge = 80;
    const totalAmount = itemsSubtotal + deliveryCharge;

    // 1. Save to draft_orders for backward compatibility
    const draftRef = doc(collection(db, "draft_orders"), leadId);
    const draftPayload = {
      id: leadId,
      customerName: "WhatsApp Bot Lead",
      customerPhone: orderState.phone,
      address: orderState.address,
      items: orderState.products.map(p => ({
        productId: p.id,
        name: p.name,
        price: p.price,
        quantity: p.quantity
      })),
      totalAmount,
      status: "sent_to_whatsapp",
      createdAt: new Date().toISOString(),
      sessionType: "WhatsApp Bot",
      paymentMethod: "Cash on Delivery",
      isPaid: false
    };
    await setDoc(draftRef, sanitizeForFirestore(draftPayload));

    // 2. Save to chat_leads with the requested schema
    const leadRef = doc(collection(db, "chat_leads"), leadId);
    const leadPayload = {
      id: leadId,
      customer_name: "WhatsApp Chat Lead",
      customer_phone: orderState.phone || "",
      customer_address: orderState.address || "",
      items: orderState.products.map(p => ({
        product_id: p.id,
        name_en: p.name,
        quantity: p.quantity,
        unit_price: p.price
      })),
      total: totalAmount,
      conversation_summary: generateConversationSummary(messages, orderState),
      status: "sent_to_whatsapp" as const,
      created_at: new Date(),
      last_updated_at: new Date()
    };
    await setDoc(leadRef, sanitizeForFirestore(leadPayload));

    console.log("Successfully saved draft lead to both draft_orders and chat_leads collections:", leadId);
    return leadPayload;
  } catch (error) {
    console.error("Error saving lead order to Firestore:", error);
    throw error;
  }
}

/**
 * Helper to normalize and clean WhatsApp phone numbers to international digits
 */
export function formatWhatsAppNumber(rawNumber?: string): string {
  if (!rawNumber) return '8801755837545';
  let digits = rawNumber.replace(/\D/g, '');
  if (digits.startsWith('800')) {
    digits = '880' + digits.slice(3);
  } else if (digits.startsWith('01')) {
    digits = '880' + digits.slice(1);
  } else if (!digits.startsWith('880') && digits.length === 10 && digits.startsWith('1')) {
    digits = '880' + digits;
  }
  if (digits === '8801712345678' || digits === '01712345678' || !digits) {
    digits = '8801755837545';
  }
  return digits;
}

/**
 * Retrieves the site settings to fetch the WhatsApp number
 */
export async function fetchSiteSettings(): Promise<{ whatsappNumber: string }> {
  // 1. Try memory / local theme settings cache first for immediate zero-latency result
  try {
    const globalTheme = themeService.getGlobalTheme();
    if (globalTheme) {
      const contactNumber = globalTheme.contactPhone || (globalTheme as any).whatsappNumber;
      if (contactNumber) {
        const cleaned = formatWhatsAppNumber(contactNumber);
        if (cleaned) {
          return { whatsappNumber: cleaned };
        }
      }
    }
  } catch {
    // Continue to Firestore check
  }

  // 2. Fallback to querying Firestore site_settings safely
  try {
    const settingsRef = doc(db, 'site_settings', 'theme_global');
    const docSnap = await getDoc(settingsRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      if (data && (data.contactPhone || data.whatsappNumber)) {
        const cleaned = formatWhatsAppNumber(data.contactPhone || data.whatsappNumber);
        return { whatsappNumber: cleaned };
      }
    }
  } catch (error) {
    // Graceful offline fallback: log as warning without triggering console.error tracking
    console.warn("[ChatbotService] Using default WhatsApp number (offline/cached):", error instanceof Error ? error.message : error);
  }

  // 3. Fallback to default WhatsApp number
  return { whatsappNumber: '8801755837545' };
}
