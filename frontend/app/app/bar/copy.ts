// Textos de la barra del demo y de la guía para jurados (en, es, pt).
// Mismo contenido que textos.json: usá el que te sirva para tu sistema de traducciones.

export type Lang = "en" | "es" | "pt";
export type RoleId = "user" | "provider" | "issuer" | "admin";

/** Orden en la barra y en "Siguiente vista". */
export const ROLE_ORDER: RoleId[] = ["user", "provider", "issuer", "admin"];

/** Ruta de cada rol en la app. */
export const ROLE_HREF: Record<RoleId, string> = {
  user: "/app/user",
  provider: "/app/provider",
  issuer: "/app/issuer",
  admin: "/app/admin",
};

/** Dispositivo con el que abre cada rol: el usuario en celular, el resto en escritorio. */
export const ROLE_DEVICE: Record<RoleId, "phone" | "desktop"> = {
  user: "phone",
  provider: "desktop",
  issuer: "desktop",
  admin: "desktop",
};

export const LANGS: { id: Lang; name: string }[] = [
  { id: "en", name: "English" },
  { id: "es", name: "Español" },
  { id: "pt", name: "Português" },
];

export const DEFAULT_LANG: Lang = "en";

export const COPY = {
  "en": {
    "bar": {
      "viewAs": "View as",
      "viewAsMenu": "See the demo from the side of",
      "device": "Device",
      "phone": "Phone",
      "desktop": "Desktop",
      "wallet": "Wallet",
      "walletTest": "Test wallet",
      "walletTestDesc": "Loaded with test gold, silver and Berkshire",
      "walletLace": "Lace",
      "walletLaceDesc": "Connect your Cardano wallet (preprod)",
      "language": "Language",
      "guide": "Guide",
      "openGuide": "Open the guide",
      "openGuideDesc": "Walk through the demo in six steps",
      "judgesPage": "Page for judges",
      "judgesPageDesc": "Architecture, decisions and repository"
    },
    "stage": {
      "viewingAs": "You are viewing the app as",
      "tryThis": "Try this",
      "nextView": "Next view"
    },
    "roles": {
      "user": {
        "name": "User",
        "menu": "Borrows USDrf and uses it",
        "description": "Holds tokenized gold, silver or Berkshire. Needs dollars and wants to keep the assets: borrows USDrf against them.",
        "tryThis": "Borrow 500 USDrf against your gold."
      },
      "provider": {
        "name": "Lender",
        "menu": "Supplies the USDrf",
        "description": "Deposits USDrf in the pool and earns interest only while the money is lent out.",
        "tryThis": "See how much of your deposit is lent and what you earned."
      },
      "issuer": {
        "name": "Issuer",
        "menu": "Tracks its tokens",
        "description": "The tokenizer sees how many of its tokens are pledged as collateral and how its market moves.",
        "tryThis": "See how many of your tokens back loans today."
      },
      "admin": {
        "name": "Lintel",
        "menu": "Runs the markets",
        "description": "Sets the rules for each asset and watches the health of every credit line.",
        "tryThis": "Drop the gold price and see which lines get a warning."
      }
    },
    "tour": {
      "counter": "Step {a} of {b}",
      "back": "Back",
      "next": "Next",
      "done": "Done",
      "start": "Start",
      "skip": "Skip",
      "notNow": "Not now",
      "welcome": {
        "title": "Welcome to Lintel",
        "text": "See the app from all four sides of a loan. Here is how, in six steps."
      },
      "steps": [
        {
          "target": "rol",
          "title": "Choose your side",
          "text": "Each side has its own app: the user borrows, the lender supplies USDrf, the issuer tracks its tokens and Lintel runs the markets. What you do in one shows up in the others."
        },
        {
          "target": "app",
          "title": "Start with the user",
          "text": "This is the app that matters most. From her phone, Rosa borrows USDrf without selling her gold. Tap Borrow and follow the loan until you sign it."
        },
        {
          "target": "siguiente",
          "title": "Then switch sides",
          "text": "Next view takes you to the lender, where Rosa’s loan comes out of the pool. Keep going until Lintel."
        },
        {
          "target": "dispositivo",
          "title": "Phone or desktop",
          "text": "The user opens on a phone; lender, issuer and Lintel on desktop. Switch whenever you like."
        },
        {
          "target": "billetera",
          "title": "Test wallet",
          "text": "It already holds test gold, silver and Berkshire, so you can try everything without installing anything. If you have Lace on preprod, connect it here."
        },
        {
          "target": "guia",
          "title": "The guide stays here",
          "text": "Open it again any time. The page for judges, with the architecture and the repository, is here too. Change the language right next to it."
        }
      ]
    }
  },
  "es": {
    "bar": {
      "viewAs": "Ver como",
      "viewAsMenu": "Ver el demo desde el lado de",
      "device": "Dispositivo",
      "phone": "Celular",
      "desktop": "Escritorio",
      "wallet": "Billetera",
      "walletTest": "De prueba",
      "walletTestDesc": "Con oro, plata y Berkshire de prueba cargados",
      "walletLace": "Lace",
      "walletLaceDesc": "Conectá tu billetera de Cardano (preprod)",
      "language": "Idioma",
      "guide": "Guía",
      "openGuide": "Ver la guía",
      "openGuideDesc": "Recorré el demo en seis pasos",
      "judgesPage": "Página para jurados",
      "judgesPageDesc": "Arquitectura, decisiones y repositorio"
    },
    "stage": {
      "viewingAs": "Estás viendo la app como",
      "tryThis": "Probá esto",
      "nextView": "Siguiente vista"
    },
    "roles": {
      "user": {
        "name": "Usuario",
        "menu": "Pide USDrf y los usa",
        "description": "Tiene oro, plata o Berkshire tokenizados. Necesita dólares y quiere conservar sus activos: pide USDrf con ellos como garantía.",
        "tryThis": "Pedí 500 USDrf con tu oro de garantía."
      },
      "provider": {
        "name": "Prestamista",
        "menu": "Pone los USDrf",
        "description": "Deposita USDrf en el pool y gana interés solo mientras su plata está prestada.",
        "tryThis": "Mirá qué parte de tu depósito está prestada y cuánto ganaste."
      },
      "issuer": {
        "name": "Emisor",
        "menu": "Sigue sus tokens",
        "description": "La tokenizadora ve cuántos de sus tokens están en garantía y cómo se mueve su mercado.",
        "tryThis": "Mirá cuántos de tus tokens respaldan préstamos hoy."
      },
      "admin": {
        "name": "Lintel",
        "menu": "Opera los mercados",
        "description": "Define las reglas de cada activo y vigila la salud de las líneas.",
        "tryThis": "Bajá el precio del oro y mirá qué líneas entran en aviso."
      }
    },
    "tour": {
      "counter": "Paso {a} de {b}",
      "back": "Atrás",
      "next": "Siguiente",
      "done": "Listo",
      "start": "Empezar",
      "skip": "Saltar",
      "notNow": "Ahora no",
      "welcome": {
        "title": "Bienvenido a Lintel",
        "text": "Mirá la app desde los cuatro lados del préstamo. Te mostramos cómo en seis pasos."
      },
      "steps": [
        {
          "target": "rol",
          "title": "Elegí desde qué lado mirar",
          "text": "Cada lado tiene su app: el usuario pide, el prestamista pone los USDrf, el emisor sigue sus tokens y Lintel opera los mercados. Lo que hacés en uno se ve en los otros."
        },
        {
          "target": "app",
          "title": "Empezá por el usuario",
          "text": "Es la app que más importa. Desde el celular, Rosa pide USDrf sin vender su oro. Tocá Pedir y seguí el préstamo hasta firmarlo."
        },
        {
          "target": "siguiente",
          "title": "Después, cambiá de lado",
          "text": "Con Siguiente vista pasás al prestamista y ves cómo el préstamo de Rosa sale de su pool. Seguí hasta Lintel."
        },
        {
          "target": "dispositivo",
          "title": "Celular o escritorio",
          "text": "El usuario abre en celular; prestamista, emisor y Lintel, en escritorio. Podés cambiarlo cuando quieras."
        },
        {
          "target": "billetera",
          "title": "Billetera de prueba",
          "text": "Ya tiene oro, plata y Berkshire de prueba para que pruebes sin instalar nada. Si tenés Lace en preprod, conectala desde acá."
        },
        {
          "target": "guia",
          "title": "La guía queda acá",
          "text": "Volvé a verla cuando quieras. Acá también está la página para jurados, con la arquitectura y el repositorio. El idioma se cambia al lado."
        }
      ]
    }
  },
  "pt": {
    "bar": {
      "viewAs": "Ver como",
      "viewAsMenu": "Ver a demo pelo lado de",
      "device": "Dispositivo",
      "phone": "Celular",
      "desktop": "Computador",
      "wallet": "Carteira",
      "walletTest": "De teste",
      "walletTestDesc": "Com ouro, prata e Berkshire de teste",
      "walletLace": "Lace",
      "walletLaceDesc": "Conecte sua carteira Cardano (preprod)",
      "language": "Idioma",
      "guide": "Guia",
      "openGuide": "Ver o guia",
      "openGuideDesc": "Percorra a demo em seis passos",
      "judgesPage": "Página para jurados",
      "judgesPageDesc": "Arquitetura, decisões e repositório"
    },
    "stage": {
      "viewingAs": "Você está vendo o app como",
      "tryThis": "Experimente",
      "nextView": "Próxima visão"
    },
    "roles": {
      "user": {
        "name": "Usuário",
        "menu": "Pede USDrf e usa",
        "description": "Tem ouro, prata ou Berkshire tokenizados. Precisa de dólares e quer manter seus ativos: pede USDrf com eles como garantia.",
        "tryThis": "Peça 500 USDrf com seu ouro como garantia."
      },
      "provider": {
        "name": "Credor",
        "menu": "Coloca os USDrf",
        "description": "Deposita USDrf no pool e ganha juros só enquanto o dinheiro está emprestado.",
        "tryThis": "Veja quanto do seu depósito está emprestado e quanto você ganhou."
      },
      "issuer": {
        "name": "Emissor",
        "menu": "Acompanha seus tokens",
        "description": "A tokenizadora vê quantos dos seus tokens estão em garantia e como seu mercado se move.",
        "tryThis": "Veja quantos dos seus tokens garantem empréstimos hoje."
      },
      "admin": {
        "name": "Lintel",
        "menu": "Opera os mercados",
        "description": "Define as regras de cada ativo e acompanha a saúde das linhas.",
        "tryThis": "Baixe o preço do ouro e veja quais linhas entram em alerta."
      }
    },
    "tour": {
      "counter": "Passo {a} de {b}",
      "back": "Voltar",
      "next": "Próximo",
      "done": "Pronto",
      "start": "Começar",
      "skip": "Pular",
      "notNow": "Agora não",
      "welcome": {
        "title": "Bem-vindo ao Lintel",
        "text": "Veja o app pelos quatro lados do empréstimo. Mostramos como em seis passos."
      },
      "steps": [
        {
          "target": "rol",
          "title": "Escolha de que lado olhar",
          "text": "Cada lado tem seu app: o usuário pede, o credor coloca os USDrf, o emissor acompanha seus tokens e o Lintel opera os mercados. O que você faz em um aparece nos outros."
        },
        {
          "target": "app",
          "title": "Comece pelo usuário",
          "text": "É o app que mais importa. Pelo celular, Rosa pede USDrf sem vender seu ouro. Toque em Pedir e siga o empréstimo até assinar."
        },
        {
          "target": "siguiente",
          "title": "Depois, mude de lado",
          "text": "Em Próxima visão você vai para o credor e vê o empréstimo de Rosa sair do pool. Siga até o Lintel."
        },
        {
          "target": "dispositivo",
          "title": "Celular ou computador",
          "text": "O usuário abre no celular; credor, emissor e Lintel, no computador. Você pode trocar quando quiser."
        },
        {
          "target": "billetera",
          "title": "Carteira de teste",
          "text": "Já tem ouro, prata e Berkshire de teste para você experimentar sem instalar nada. Se você tem Lace na preprod, conecte aqui."
        },
        {
          "target": "guia",
          "title": "O guia fica aqui",
          "text": "Volte a ele quando quiser. Aqui também está a página para jurados, com a arquitetura e o repositório. O idioma muda ao lado."
        }
      ]
    }
  }
} as const;
