# Rajveer Travels — how the three roles work together

```mermaid
flowchart LR
    subgraph ADMIN[ADMIN]
        direction TB
        A1[Log in]
        A2[Add bus and seats]
        A3[Add route and fare]
        A4[Create trip]
        A5[Assign conductor to bus]
        A1 --> A2 --> A3 --> A4 --> A5
    end

    subgraph USER[USER / PASSENGER]
        direction TB
        U1[Search trips]
        U2[Choose bus and seats]
        U3[Enter passenger details]
        U4[Pay for ticket]
        U5[Receive ticket with QR code]
        U1 --> U2 --> U3 --> U4 --> U5
    end

    subgraph CONDUCTOR[CONDUCTOR]
        direction TB
        C1[Log in]
        C2[Open assigned trip]
        C3[Scan passenger QR ticket]
        C4{Ticket valid and paid?}
        C5[Mark passenger boarded]
        C6[Show invalid ticket message]
        C1 --> C2 --> C3 --> C4
        C4 -->|Yes| C5
        C4 -->|No| C6
    end

    A4 -->|Trip becomes available| U1
    A5 -->|Assigned trip appears| C2
    U5 -->|Passenger shows QR ticket| C3
    C5 -->|Boarding status saved| SYSTEM[(Shared booking system)]
    U4 -->|Payment and booking saved| SYSTEM
    A2 -->|Bus and trip details saved| SYSTEM
```

**In short:** Admin adds the bus, route, and trip, then assigns a conductor. The user books an available trip and receives a QR ticket after payment. The conductor opens the assigned trip, scans the QR ticket, and marks the passenger boarded if it is valid.
