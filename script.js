
import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    updateProfile,
    signOut,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";

import {
    ref,
    set,
    get,
    push,
    onValue,
    remove,
    runTransaction,
    onDisconnect
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-database.js";

import { auth, database } from "./firebase.js";

/* =========================================
   CONFIGURATION
========================================= */

const ROOM_CAPACITY = 5;
const INVITE_DURATION = 24 * 60 * 60 * 1000;

const SLOT_IDS = [
    "slot1",
    "slot2",
    "slot3",
    "slot4",
    "slot5"
];

const INVITE_CHARACTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const SERVER_TIMESTAMP = { ".sv": "timestamp" };

/* =========================================
   DOM ELEMENTS
========================================= */

const authPage = document.getElementById("authPage");
const dashboardPage = document.getElementById("dashboardPage");
const chatPage = document.getElementById("chatPage");

const authForm = document.getElementById("authForm");
const formTitle = document.getElementById("formTitle");
const formDescription = document.getElementById("formDescription");
const nameGroup = document.getElementById("nameGroup");
const usernameInput = document.getElementById("username");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const submitBtn = document.getElementById("submitBtn");
const switchBtn = document.getElementById("switchBtn");
const switchText = document.getElementById("switchText");
const authMessage = document.getElementById("message");

const logoutBtn = document.getElementById("logoutBtn");
const createRoomBtn = document.getElementById("createRoomBtn");
const joinRoomForm = document.getElementById("joinRoomForm");
const inviteCodeInput = document.getElementById("inviteCode");
const dashboardMessage = document.getElementById("dashboardMessage");

const leaveRoomBtn = document.getElementById("leaveRoomBtn");
const closeRoomBtn = document.getElementById("closeRoomBtn");
const roomTitle = document.getElementById("roomTitle");
const roomStatus = document.getElementById("roomStatus");
const copyInviteBtn = document.getElementById("copyInviteBtn");
const messagesContainer = document.getElementById("messagesContainer");
const emptyChat = document.getElementById("emptyChat");
const messagesList = document.getElementById("messagesList");
const messageForm = document.getElementById("messageForm");
const messageInput = document.getElementById("messageInput");
const sendMessageBtn = document.getElementById("sendMessageBtn");
const chatMessage = document.getElementById("chatMessage");

const membersList = document.getElementById("membersList");
const membersCount = document.getElementById("membersCount");

const globalConnectionStatus = document.getElementById("globalConnectionStatus");
const globalConnectionText = document.getElementById("globalConnectionText");

/* =========================================
   APP STATE
========================================= */

let currentUser = null;

let currentRoomId = null;
let currentInviteCode = null;
let currentSlotId = null;

let isRegisterMode = true;
let isSendingMessage = false;
let isCreatingRoom = false;
let isJoiningRoom = false;

let unsubscribeSlots = null;
let unsubscribeMessages = null;
let unsubscribeClosed = null;
let unsubscribePresence = null;
let unsubscribeRoomConnection = null;
let unsubscribeGlobalConnection = null;

let currentPresenceRef = null;
let currentPresenceDisconnect = null;
let currentPresenceConnectionId = null;

let latestSlots = {};
let latestPresence = {};

/* =========================================
   GENERAL HELPERS
========================================= */

function showPage(pageName) {
    authPage.hidden = pageName !== "auth";
    dashboardPage.hidden = pageName !== "dashboard";
    chatPage.hidden = pageName !== "chat";
}

function showMessage(element, message, type = "error") {
    if (!element) return;

    element.textContent = message || "";
    element.dataset.type = type;
}

function clearMessage(element) {
    if (!element) return;

    element.textContent = "";
    delete element.dataset.type;
}

function setButtonLoading(button, loading, loadingText = "Please wait...") {
    if (!button) return;

    button.disabled = loading;

    const text = button.querySelector(".button-text");

    if (!text) return;

    if (loading) {
        button.dataset.originalText = text.textContent;
        text.textContent = loadingText;
    } else if (button.dataset.originalText) {
        text.textContent = button.dataset.originalText;
        delete button.dataset.originalText;
    }
}

function getUsername() {
    return (
        currentUser?.displayName ||
        currentUser?.email?.split("@")[0] ||
        "NOVA Member"
    );
}

function getSlotRef(roomId, slotId) {
    return ref(database, `rooms/${roomId}/slots/${slotId}`);
}

function generateInviteCode(length = 10) {
    const values = new Uint32Array(length);
    crypto.getRandomValues(values);

    return Array.from(values)
        .map(value => INVITE_CHARACTERS[value % INVITE_CHARACTERS.length])
        .join("");
}

function generateConnectionId() {
    if (crypto.randomUUID) {
        return crypto.randomUUID().replaceAll("-", "");
    }

    return (
        Date.now().toString(36) +
        Math.random().toString(36).slice(2, 14)
    );
}

function formatTime(timestamp) {
    if (!Number.isFinite(Number(timestamp))) return "";

    return new Date(Number(timestamp)).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });
}

function getFriendlyAuthError(error) {
    const errors = {
        "auth/email-already-in-use": "This email is already registered.",
        "auth/invalid-email": "Please enter a valid email address.",
        "auth/weak-password": "Your password must be at least 6 characters.",
        "auth/invalid-credential": "Email or password is incorrect.",
        "auth/user-not-found": "No account was found with this email.",
        "auth/wrong-password": "Your password is incorrect.",
        "auth/too-many-requests": "Too many attempts. Please try again later.",
        "auth/network-request-failed": "Network connection failed. Check your internet."
    };

    return errors[error.code] || "Something went wrong. Please try again.";
}

/* =========================================
   AUTHENTICATION UI
========================================= */

function updateAuthMode() {
    nameGroup.hidden = !isRegisterMode;

    formTitle.textContent = isRegisterMode
        ? "Create your space."
        : "Welcome back.";

    formDescription.textContent = isRegisterMode
        ? "Join NOVA and start your private journey."
        : "Sign in and return to your private space.";

    const buttonText = submitBtn.querySelector(".button-text");

    if (buttonText) {
        buttonText.textContent = isRegisterMode
            ? "Create Account"
            : "Sign In";
    }

    switchText.textContent = isRegisterMode
        ? "Already have an account?"
        : "New to NOVA?";

    switchBtn.textContent = isRegisterMode
        ? "Sign in"
        : "Create account";

    passwordInput.autocomplete = isRegisterMode
        ? "new-password"
        : "current-password";

    clearMessage(authMessage);
}

switchBtn.addEventListener("click", () => {
    isRegisterMode = !isRegisterMode;
    updateAuthMode();
});

/* =========================================
   AUTHENTICATION
========================================= */

authForm.addEventListener("submit", async event => {
    event.preventDefault();

    if (!authForm.reportValidity()) return;

    clearMessage(authMessage);

    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const username = usernameInput.value.trim();

    if (isRegisterMode && !username) {
        showMessage(authMessage, "Please enter your name.");
        return;
    }

    if (username.length > 30) {
        showMessage(authMessage, "Your name must be 30 characters or less.");
        return;
    }

    setButtonLoading(submitBtn, true);

    try {
        if (isRegisterMode) {
            const credential = await createUserWithEmailAndPassword(
                auth,
                email,
                password
            );

            await updateProfile(credential.user, {
                displayName: username
            });

            await set(ref(database, `users/${credential.user.uid}`), {
                username,
                email,
                createdAt: Date.now()
            });

            showMessage(authMessage, "Your NOVA account is ready.", "success");

        } else {
            await signInWithEmailAndPassword(auth, email, password);
        }

    } catch (error) {
        console.error("Authentication error:", error);

        showMessage(authMessage, getFriendlyAuthError(error));

    } finally {
        setButtonLoading(submitBtn, false);
    }
});

/* =========================================
   GLOBAL CONNECTION STATUS
========================================= */

function updateGlobalConnection(isConnected) {
    if (!globalConnectionStatus) return;

    globalConnectionStatus.hidden = !currentUser || isConnected;

    if (globalConnectionText) {
        globalConnectionText.textContent = isConnected
            ? "Connected"
            : "Connection lost. Reconnecting...";
    }
}

unsubscribeGlobalConnection = onValue(
    ref(database, ".info/connected"),
    snapshot => {
        updateGlobalConnection(snapshot.val() === true);
    },
    error => {
        console.error("Global connection listener:", error);
        updateGlobalConnection(false);
    }
);

/* =========================================
   ROOM LISTENER CLEANUP
========================================= */

function stopRoomListeners() {
    if (unsubscribeSlots) {
        unsubscribeSlots();
        unsubscribeSlots = null;
    }

    if (unsubscribeMessages) {
        unsubscribeMessages();
        unsubscribeMessages = null;
    }

    if (unsubscribeClosed) {
        unsubscribeClosed();
        unsubscribeClosed = null;
    }

    if (unsubscribePresence) {
        unsubscribePresence();
        unsubscribePresence = null;
    }

    if (unsubscribeRoomConnection) {
        unsubscribeRoomConnection();
        unsubscribeRoomConnection = null;
    }
}

async function cleanupPresence() {
    const presenceRefToRemove = currentPresenceRef;
    const disconnectToCancel = currentPresenceDisconnect;

    currentPresenceRef = null;
    currentPresenceDisconnect = null;
    currentPresenceConnectionId = null;

    if (disconnectToCancel) {
        try {
            await disconnectToCancel.cancel();
        } catch (error) {
            console.warn("Presence disconnect cleanup:", error);
        }
    }

    if (presenceRefToRemove) {
        try {
            await remove(presenceRefToRemove);
        } catch (error) {
            console.warn("Presence cleanup:", error);
        }
    }
}

async function resetRoomState() {
    stopRoomListeners();
    await cleanupPresence();

    currentRoomId = null;
    currentInviteCode = null;
    currentSlotId = null;

    // Reset member data from the previous room.
    latestSlots = {};
    latestPresence = {};

    messagesList.replaceChildren();
    membersList.replaceChildren();

    membersCount.textContent = "0 / 5";
    emptyChat.hidden = false;

    clearMessage(chatMessage);
}

/* =========================================
   AUTH STATE
========================================= */

onAuthStateChanged(auth, async user => {
    currentUser = user;

    if (!user) {
        await resetRoomState();
        showPage("auth");
        updateGlobalConnection(false);
        return;
    }

    await resetRoomState();

    showPage("dashboard");
    clearMessage(dashboardMessage);
    updateGlobalConnection(true);
});

/* =========================================
   CREATE ROOM
========================================= */

createRoomBtn.addEventListener("click", async () => {
    if (!currentUser || isCreatingRoom) return;

    isCreatingRoom = true;
    createRoomBtn.disabled = true;

    clearMessage(dashboardMessage);

    let roomId = null;

    try {
        const roomReference = push(ref(database, "rooms"));
        roomId = roomReference.key;

        if (!roomId) {
            throw new Error("Could not create a room ID.");
        }

        const createdAt = Date.now();

        await set(ref(database, `rooms/${roomId}/info`), {
            createdBy: currentUser.uid,
            createdAt
        });

        await set(getSlotRef(roomId, "slot1"), {
            uid: currentUser.uid,
            role: "owner",
            joinedAt: createdAt,
            displayName: getUsername()
        });

        let inviteCode = null;

        for (let attempt = 0; attempt < 8; attempt++) {
            const candidate = generateInviteCode();
            const existing = await get(ref(database, `invites/${candidate}`));

            if (!existing.exists()) {
                inviteCode = candidate;
                break;
            }
        }

        if (!inviteCode) {
            throw new Error("Could not generate an invitation code.");
        }

        await set(ref(database, `invites/${inviteCode}`), {
            roomId,
            createdBy: currentUser.uid,
            createdAt,
            expiresAt: createdAt + INVITE_DURATION
        });

        await openRoom(roomId, inviteCode, "slot1");

    } catch (error) {
        console.error("Create room error:", error);

        showMessage(
            dashboardMessage,
            "Could not create the room. Please check your connection and try again."
        );

    } finally {
        isCreatingRoom = false;
        createRoomBtn.disabled = false;
    }
});

/* =========================================
   JOIN ROOM
========================================= */

joinRoomForm.addEventListener("submit", async event => {
    event.preventDefault();

    if (!currentUser || isJoiningRoom) return;

    clearMessage(dashboardMessage);

    const code = inviteCodeInput.value.trim().toUpperCase();

    if (!/^[A-HJ-NP-Z2-9]{10}$/.test(code)) {
        showMessage(
            dashboardMessage,
            "Please enter a valid 10-character invitation code."
        );
        return;
    }

    isJoiningRoom = true;

    const joinButton = joinRoomForm.querySelector("button[type='submit']");

    if (joinButton) joinButton.disabled = true;

    try {
        const inviteSnapshot = await get(ref(database, `invites/${code}`));

        if (!inviteSnapshot.exists()) {
            throw new Error("INVITE_NOT_FOUND");
        }

        const invite = inviteSnapshot.val();

        if (
            !invite ||
            !invite.roomId ||
            !invite.createdBy ||
            !Number.isFinite(invite.expiresAt) ||
            invite.expiresAt <= Date.now()
        ) {
            throw new Error("INVITE_EXPIRED");
        }

        const roomId = invite.roomId;

        const [infoSnapshot, closedSnapshot, slotsSnapshot] = await Promise.all([
            get(ref(database, `rooms/${roomId}/info`)),
            get(ref(database, `rooms/${roomId}/closed`)),
            get(ref(database, `rooms/${roomId}/slots`))
        ]);

        if (!infoSnapshot.exists()) {
            throw new Error("ROOM_NOT_FOUND");
        }

        if (infoSnapshot.val().createdBy !== invite.createdBy) {
            throw new Error("INVALID_INVITE");
        }

        if (closedSnapshot.val() === true) {
            throw new Error("ROOM_CLOSED");
        }

        const slots = slotsSnapshot.val() || {};

        // Check whether the user already belongs to this room.
        for (const slotId of SLOT_IDS) {
            if (slots[slotId]?.uid === currentUser.uid) {
                await openRoom(roomId, code, slotId);
                return;
            }
        }

        // Reserve an empty slot atomically.
        let reservedSlotId = null;

        for (const slotId of SLOT_IDS.slice(1)) {
            const transaction = await runTransaction(
                getSlotRef(roomId, slotId),
                currentData => {
                    if (currentData !== null) return;

                    return {
                        uid: currentUser.uid,
                        role: "guest",
                        joinedAt: Date.now(),
                        inviteCode: code,
                        displayName: getUsername()
                    };
                },
                {
                    applyLocally: false
                }
            );

            if (transaction.committed) {
                reservedSlotId = slotId;
                break;
            }
        }

        if (!reservedSlotId) {
            const refreshedSlots = await get(
                ref(database, `rooms/${roomId}/slots`)
            );

            const latest = refreshedSlots.val() || {};

            for (const slotId of SLOT_IDS) {
                if (latest[slotId]?.uid === currentUser.uid) {
                    reservedSlotId = slotId;
                    break;
                }
            }
        }

        if (!reservedSlotId) {
            throw new Error("ROOM_FULL");
        }

        await openRoom(roomId, code, reservedSlotId);

    } catch (error) {
        console.error("Join room error:", error);

        const messages = {
            "INVITE_NOT_FOUND": "This invitation code does not exist.",
            "INVITE_EXPIRED": "This invitation has expired.",
            "INVALID_INVITE": "This invitation is not valid for this room.",
            "ROOM_NOT_FOUND": "This room no longer exists.",
            "ROOM_CLOSED": "This room has been permanently closed.",
            "ROOM_FULL": "This room already has five members."
        };

        showMessage(
            dashboardMessage,
            messages[error.message] ||
            "Could not join the room. Please check your connection and try again."
        );

    } finally {
        isJoiningRoom = false;

        if (joinButton) joinButton.disabled = false;
    }
});

/* =========================================
   OPEN ROOM
========================================= */

async function openRoom(roomId, code, slotId) {
    stopRoomListeners();
    await cleanupPresence();

    currentRoomId = roomId;
    currentInviteCode = code;
    currentSlotId = slotId;

    latestSlots = {};
    latestPresence = {};

    showPage("chat");

    clearMessage(chatMessage);

    messagesList.replaceChildren();
    membersList.replaceChildren();

    emptyChat.hidden = false;
    closeRoomBtn.hidden = slotId !== "slot1";

    roomTitle.textContent = "Private Room";
    roomStatus.textContent = "Connecting...";
    membersCount.textContent = "0 / 5";

    try {
        const [infoSnapshot, slotSnapshot, closedSnapshot] = await Promise.all([
            get(ref(database, `rooms/${roomId}/info`)),
            get(getSlotRef(roomId, slotId)),
            get(ref(database, `rooms/${roomId}/closed`))
        ]);

        if (!infoSnapshot.exists()) {
            throw new Error("Room information not found.");
        }

        if (closedSnapshot.val() === true) {
            throw new Error("This room has been closed.");
        }

        if (
            !slotSnapshot.exists() ||
            slotSnapshot.val()?.uid !== currentUser.uid
        ) {
            throw new Error("Your room membership could not be verified.");
        }

        if (
            slotId === "slot1" &&
            infoSnapshot.val().createdBy !== currentUser.uid
        ) {
            throw new Error("Only the room owner can use this slot.");
        }

        roomTitle.textContent = "NOVA Private Space";

        startRoomListeners(roomId);
        startPresence(roomId, slotId);

        messageInput.disabled = false;
        sendMessageBtn.disabled = false;

    } catch (error) {
        console.error("Open room error:", error);

        await resetRoomState();
        showPage("dashboard");

        showMessage(
            dashboardMessage,
            error.message || "Could not open this room."
        );
    }
}

/* =========================================
   ROOM LISTENERS
========================================= */

function startRoomListeners(roomId) {
    unsubscribeSlots = onValue(
        ref(database, `rooms/${roomId}/slots`),
        snapshot => {
            renderMembers(snapshot.val() || {}, null);
        },
        error => {
            console.error("Slots listener:", error);
            showMessage(chatMessage, "Could not load room members.");
        }
    );

    unsubscribeMessages = onValue(
        ref(database, `rooms/${roomId}/messages`),
        snapshot => {
            renderMessages(snapshot.val() || {});
        },
        error => {
            console.error("Messages listener:", error);
            showMessage(chatMessage, "Could not load messages.");
        }
    );

    unsubscribeClosed = onValue(
        ref(database, `rooms/${roomId}/closed`),
        async snapshot => {
            if (snapshot.val() !== true) return;

            stopRoomListeners();
            await cleanupPresence();

            currentRoomId = null;
            currentInviteCode = null;
            currentSlotId = null;

            latestSlots = {};
            latestPresence = {};

            showPage("dashboard");

            showMessage(
                dashboardMessage,
                "This room has been permanently closed.",
                "success"
            );
        },
        error => {
            console.error("Room closure listener:", error);
        }
    );

    unsubscribePresence = onValue(
        ref(database, `rooms/${roomId}/presence`),
        snapshot => {
            renderMembers(null, snapshot.val() || {});
        },
        error => {
            console.error("Presence listener:", error);
            showMessage(chatMessage, "Online status is temporarily unavailable.");
        }
    );
}

/* =========================================
   REALTIME PRESENCE
========================================= */

function startPresence(roomId, slotId) {
    const connectionReference = ref(database, ".info/connected");

    const connectionId = generateConnectionId();

    const presenceReference = ref(
        database,
        `rooms/${roomId}/presence/${currentUser.uid}/${connectionId}`
    );

    const disconnectReference = onDisconnect(presenceReference);

    currentPresenceRef = presenceReference;
    currentPresenceDisconnect = disconnectReference;
    currentPresenceConnectionId = connectionId;

    unsubscribeRoomConnection = onValue(
        connectionReference,
        async snapshot => {
            const connected = snapshot.val() === true;

            if (!connected) {
                roomStatus.textContent = "Reconnecting...";
                return;
            }

            try {
                await disconnectReference.remove();

                await set(presenceReference, {
                    online: true,
                    slotId,
                    connectedAt: SERVER_TIMESTAMP
                });

                if (currentRoomId === roomId) {
                    roomStatus.textContent = "Connected";
                }

            } catch (error) {
                console.error("Presence setup error:", error);
                roomStatus.textContent = "Presence unavailable";
            }
        },
        error => {
            console.error("Connection listener:", error);
            roomStatus.textContent = "Connection unavailable";
        }
    );
}

/* =========================================
   RENDER MEMBERS
========================================= */

function renderMembers(slotsData = null, presenceData = null) {
    if (slotsData !== null) {
        latestSlots = slotsData;
    }

    if (presenceData !== null) {
        latestPresence = presenceData;
    }

    const occupiedSlots = SLOT_IDS
        .map(slotId => ({
            slotId,
            member: latestSlots[slotId]
        }))
        .filter(item => item.member?.uid);

    const occupiedCount = occupiedSlots.length;

    const onlineCount = occupiedSlots.filter(({ member }) => {
        const connections = latestPresence[member.uid] || {};

        return Object.values(connections).some(
            connection => connection?.online === true
        );
    }).length;

    membersCount.textContent = `${occupiedCount} / ${ROOM_CAPACITY}`;

    roomStatus.textContent =
        `${onlineCount} online · ${occupiedCount} members`;

    membersList.replaceChildren();

    if (occupiedSlots.length === 0) {
        const empty = document.createElement("div");
        empty.className = "members-loading";
        empty.textContent = "No members yet.";
        membersList.appendChild(empty);
        return;
    }

    occupiedSlots.forEach(({ member }) => {
        const isOwner = member.role === "owner";

        // Use the display name saved in the room slot.
        const name = member.displayName ||
            (member.uid === currentUser?.uid
                ? getUsername()
                : isOwner
                    ? "Room Owner"
                    : "NOVA Member");

        const connections = latestPresence[member.uid] || {};

        const isOnline = Object.values(connections).some(
            connection => connection?.online === true
        );

        const item = document.createElement("div");
        item.className = "member-item";

        const avatar = document.createElement("div");
        avatar.className = "member-avatar";
        avatar.textContent = name.charAt(0).toUpperCase();

        const details = document.createElement("div");
        details.className = "member-details";

        const memberName = document.createElement("span");
        memberName.className = "member-name";

        memberName.textContent =
            member.uid === currentUser?.uid
                ? `${name} (You)`
                : name;

        const role = document.createElement("span");
        role.className = "member-role";
        role.textContent = isOwner ? "Room Owner" : "Guest";

        details.append(memberName, role);

        const status = document.createElement("span");
        status.className = `member-status${isOnline ? " online" : ""}`;
        status.title = isOnline ? "Online" : "Offline";

        item.append(avatar, details, status);
        membersList.appendChild(item);
    });
}

/* =========================================
   RENDER MESSAGES
========================================= */

function renderMessages(messages) {
    messagesList.replaceChildren();

    const entries = Object.entries(messages)
        .map(([id, message]) => ({
            id,
            ...message
        }))
        .filter(message => message && typeof message.text === "string")
        .sort((a, b) => {
            return Number(a.createdAt || 0) - Number(b.createdAt || 0);
        });

    emptyChat.hidden = entries.length > 0;

    entries.forEach(message => {
        const ownMessage = message.uid === currentUser?.uid;

        const row = document.createElement("div");
        row.className = `message-row${ownMessage ? " own-message" : ""}`;

        const meta = document.createElement("div");
        meta.className = "message-meta";

        meta.textContent = ownMessage
            ? "You"
            : message.senderName || "NOVA Member";

        const bubble = document.createElement("div");
        bubble.className = "message-bubble";
        bubble.textContent = message.text;

        const time = document.createElement("div");
        time.className = "message-time";
        time.textContent = formatTime(message.createdAt);

        row.append(meta, bubble, time);
        messagesList.appendChild(row);
    });

    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

/* =========================================
   SEND MESSAGE
========================================= */

messageForm.addEventListener("submit", async event => {
    event.preventDefault();

    if (!currentUser || !currentRoomId || isSendingMessage) return;

    const text = messageInput.value.trim();

    if (!text) return;

    if (text.length > 2000) {
        showMessage(chatMessage, "Messages cannot exceed 2000 characters.");
        return;
    }

    isSendingMessage = true;
    sendMessageBtn.disabled = true;

    clearMessage(chatMessage);

    try {
        const messagesReference = ref(
            database,
            `rooms/${currentRoomId}/messages`
        );

        const newMessageReference = push(messagesReference);

        await set(newMessageReference, {
            uid: currentUser.uid,
            senderName: getUsername(),
            text,
            createdAt: Date.now()
        });

        messageInput.value = "";
        messageInput.focus();

    } catch (error) {
        console.error("Send message error:", error);

        showMessage(
            chatMessage,
            "Your message could not be sent. Please try again."
        );

    } finally {
        isSendingMessage = false;
        sendMessageBtn.disabled = false;
    }
});

/* =========================================
   COPY INVITATION
========================================= */

copyInviteBtn.addEventListener("click", async () => {
    if (!currentInviteCode) {
        showMessage(chatMessage, "No invitation code is available.");
        return;
    }

    try {
        await navigator.clipboard.writeText(currentInviteCode);

        showMessage(
            chatMessage,
            `Invitation code copied: ${currentInviteCode}`,
            "success"
        );

    } catch (error) {
        console.error("Clipboard error:", error);

        showMessage(
            chatMessage,
            `Your invitation code: ${currentInviteCode}`,
            "success"
        );
    }
});

/* =========================================
   LEAVE ROOM
========================================= */

leaveRoomBtn.addEventListener("click", async () => {
    if (!currentUser || !currentRoomId || !currentSlotId) return;

    if (currentSlotId === "slot1") {
        showMessage(
            chatMessage,
            "The room owner cannot leave. Close the room instead."
        );
        return;
    }

    leaveRoomBtn.disabled = true;

    const roomId = currentRoomId;
    const slotId = currentSlotId;

    try {
        await remove(getSlotRef(roomId, slotId));

        await resetRoomState();

        showPage("dashboard");

        showMessage(
            dashboardMessage,
            "You have left the room.",
            "success"
        );

    } catch (error) {
        console.error("Leave room error:", error);

        showMessage(
            chatMessage,
            "Could not leave the room. Please try again."
        );

    } finally {
        leaveRoomBtn.disabled = false;
    }
});

/* =========================================
   CLOSE ROOM — OWNER ONLY
========================================= */

closeRoomBtn.addEventListener("click", async () => {
    if (
        !currentUser ||
        !currentRoomId ||
        currentSlotId !== "slot1"
    ) {
        return;
    }

    const confirmed = window.confirm(
        "Permanently close this room? All members will lose access."
    );

    if (!confirmed) return;

    closeRoomBtn.disabled = true;

    try {
        const infoSnapshot = await get(
            ref(database, `rooms/${currentRoomId}/info`)
        );

        if (
            !infoSnapshot.exists() ||
            infoSnapshot.val()?.createdBy !== currentUser.uid
        ) {
            throw new Error("OWNER_VERIFICATION_FAILED");
        }

        await set(
            ref(database, `rooms/${currentRoomId}/closed`),
            true
        );

        await resetRoomState();

        showPage("dashboard");

        showMessage(
            dashboardMessage,
            "Your room has been permanently closed.",
            "success"
        );

    } catch (error) {
        console.error("Close room error:", error);

        showMessage(
            chatMessage,
            "Could not close the room. Please try again."
        );

    } finally {
        closeRoomBtn.disabled = false;
    }
});

/* =========================================
   LOGOUT
========================================= */

logoutBtn.addEventListener("click", async () => {
    logoutBtn.disabled = true;

    try {
        await resetRoomState();
        await signOut(auth);

    } catch (error) {
        console.error("Logout error:", error);

        showMessage(
            dashboardMessage,
            "Could not sign out. Please try again."
        );

    } finally {
        logoutBtn.disabled = false;
    }
});

/* =========================================
   INITIALIZE
========================================= */

updateAuthMode();
showPage("auth");
