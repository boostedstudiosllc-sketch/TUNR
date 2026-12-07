// Last Light's questions (api/_lib/lastLight.js). Server-only: the answers
// never reach a phone until that drive is over, so nobody can read the
// rare ones out of the app.
//
// Each question lists its answers by rarity, tier 1 (everyone knows it) to
// tier 5 (almost nobody will say it). An answer is "Name=alias=alias": the
// first spelling is shown, the rest also count. Spaces, dashes, dots,
// accents and capitals never matter. `strip` words are dropped from the
// front of a guess ("Toyota Supra" counts as "Supra" for the Toyota question).
//
// To add a question, add an entry with a new id; the daily order mixes it in.
// test/lastLight.test.js checks no spelling is used twice in a question.

export const QUESTIONS = [
  {
    id: "brands",
    q: "Name a car brand",
    hint: "Any country, any era.",
    strip: [],
    tiers: [
      "Toyota|Honda|Ford|Chevrolet=Chevy|BMW|Mercedes-Benz=Mercedes=Benz|Nissan|Dodge|Tesla|Jeep|Audi|Kia|Hyundai|Volkswagen=VW|Ferrari|Lamborghini=Lambo|Porsche|Subaru|Mazda|Lexus",
      "Cadillac|Buick|GMC|Chrysler|Ram|Lincoln|Acura|Infiniti|Volvo|Jaguar|Land Rover|Mitsubishi|Mini|Fiat|Genesis|Bentley|Rolls-Royce|Maserati|Alfa Romeo|Aston Martin|McLaren|Bugatti|Rivian|Lucid|Polestar",
      "Pontiac|Saturn|Oldsmobile|Plymouth|Mercury|Hummer|Scion|Suzuki|Isuzu|Saab|Lotus|Koenigsegg|Pagani|DeLorean|Peugeot|Renault|Citroën|Smart|Shelby|Dacia|Skoda|SEAT|Opel|Vauxhall",
      "AMC|Geo|Eagle|Daewoo|Studebaker|Packard|Hudson|Nash|DeSoto|Edsel|Rimac|Spyker|Noble|TVR|Morgan|Lancia|Datsun|Daihatsu|Holden|Lada|Tata|Mahindra|BYD|Geely|Fisker|Karma|VinFast|Cupra|Abarth|Alpine|Rover|Triumph|MG|Austin|Hennessey|Saleen|SSC|Zenvo|Mosler|Vector",
      "Tucker|Duesenberg|Cord|Auburn|Pierce-Arrow|Hispano-Suiza|Facel Vega|Iso|Bizzarrini|De Tomaso|Qvale|Panoz|Callaway|Yugo|Sterling|Merkur|Trabant|Wartburg|Zastava|Proton|Perodua|Hindustan|Kaiser|Frazer|Willys|Rambler|Checker|Avanti|Bricklin|Lagonda|Bristol|Jensen|Gumpert|Apollo|W Motors|Ascari|Vencer|Arash|Hongqi|NIO|XPeng|Zeekr|Lynk & Co|Scout",
    ],
  },
  {
    id: "gone",
    q: "Name a car brand that isn't made anymore",
    hint: "Brands that stopped making cars.",
    strip: [],
    tiers: [
      "Pontiac|Saturn|Oldsmobile=Olds|Plymouth|Mercury|Hummer|Scion|DeLorean",
      "Saab|Geo|Eagle|AMC=American Motors|Studebaker|Edsel|Daewoo",
      "Packard|Hudson|Nash|DeSoto|Tucker|Duesenberg|Rambler|Kaiser|Willys|Datsun|Sterling|Merkur|Yugo|Triumph|Rover|Austin",
      "Cord|Auburn|Pierce-Arrow|Frazer|Checker|Avanti|Bricklin|Facel Vega|Hillman|Sunbeam|Humber|Singer|Riley|Wolseley|Morris|Holden|Trabant|Wartburg|Simca|Talbot|Panhard|Excalibur|Imperial|LaSalle|Marquette|Oakland|Essex|Terraplane|Graham-Paige=Graham|Crosley|Hupmobile|Stutz|REO|Overland|Maxwell|Chalmers|Peerless|Franklin|Locomobile|Stanley",
      "Cunningham|Muntz|Gaylord|Kissel|Marmon|Jordan|Moon|Rickenbacker|Doble|Cole|Velie|Elcar|Templar|Paige|Dort|Durant|Flint|Rugby|Whippet|Erskine|Rockne|Viking|De Vaux|Allstate|Henry J|Mercer|Simplex|Lozier",
    ],
  },
  {
    id: "popups",
    q: "Name a car with pop-up headlights",
    hint: "Make and model, or just the model.",
    strip: [],
    tiers: [
      "Mazda Miata=Miata=MX-5=MX5 Miata=NA Miata|Mazda RX-7=RX-7=RX7=FD RX-7=FC RX-7|Chevrolet Corvette=Corvette=C4 Corvette=C3 Corvette=Sting Ray|Lamborghini Countach=Countach|Pontiac Fiero=Fiero|Toyota AE86=AE86=Sprinter Trueno=Trueno",
      "Toyota MR2=MR2|Toyota Supra Mk3=Supra=Mk3 Supra|Toyota Celica=Celica|Nissan 240SX=240SX=180SX|Acura NSX=NSX=Honda NSX|Pontiac Firebird=Firebird=Trans Am|Ferrari Testarossa=Testarossa|Ferrari F40=F40|Lamborghini Diablo=Diablo|Honda Prelude=Prelude|Acura Integra=Integra|Porsche 944=944|Porsche 928=928|Lotus Esprit=Esprit|Ford Probe=Probe|Mitsubishi Eclipse=Eclipse",
      "Nissan 300ZX=300ZX=Z31|Honda Accord=Accord|Ferrari 308=308|Ferrari 328=328|Ferrari 348=348|Ferrari F355=F355=355|Ferrari 512 TR=512 TR|Lamborghini Miura=Miura|Eagle Talon=Talon|Plymouth Laser=Laser|Porsche 924=924|Subaru XT=XT|BMW M1=M1|BMW 8 Series=8 Series=E31=850i|Fiat X1/9=X1/9|Lancia Stratos=Stratos|Opel GT|Saturn SC=SC2|Dodge Charger 1968=1968 Charger=68 Charger",
      "Triumph TR7=TR7|Lotus Elan=Elan|Mitsubishi Starion=Starion|Isuzu Impulse=Impulse|Mazda 323F=323F=Astina|Lamborghini Jalpa=Jalpa|Ferrari 456=456|Ferrari Mondial=Mondial|Ferrari Daytona=Daytona=365 GTB/4|Toyota 2000GT=2000GT|Chrysler LeBaron=LeBaron|Dodge Daytona|Mercury Cougar=Cougar|Chevrolet Camaro RS=Camaro RS",
      "Cord 810=Cord|Lamborghini Urraco=Urraco|Maserati Bora=Bora|Maserati Merak=Merak|Vector W8=W8|Cizeta V16T=Cizeta|Isdera Imperator=Imperator",
    ],
  },
  {
    id: "engines",
    q: "Name an engine code",
    hint: "Like 2JZ or LS3.",
    strip: [],
    tiers: [
      "2JZ=2JZ-GTE=2JZGTE|LS1|Hemi|RB26=RB26DETT|K20=K20A|Coyote",
      "LS3|LS7|LSA|LT1|LT4|1JZ=1JZ-GTE|SR20=SR20DET|K24=K24A|B16=B16A|B18=B18C|13B=13B-REW|4G63=4G63T|EJ20|EJ257=EJ25|VQ35=VQ35DE|VR38=VR38DETT|N54|S54|B58|F20C|H22=H22A|Hellcat|EcoBoost|Godzilla",
      "N55|S55|S58|S65|S85|M54|S62|3S-GTE=3SGTE|4A-GE=4AGE|7M=7M-GTE|1UZ=1UZ-FE|2UZ|20B|4B11|RB25=RB25DET|RB20|KA24=KA24DE|VG30=VG30DETT|CA18=CA18DET|J35|J32|D16|H23|EA888|1.8T|VR6|302|351 Windsor=Windsor|Voodoo|Predator|LT5|LS6|LS9|L98|Small Block=SBC=350 Small Block|Big Block=BBC=454|M156|M157|M177|M178|Powerstroke|Duramax|Cummins",
      "RB30|FA20|EJ207|6G72|3S-GE|2ZZ=2ZZ-GE|2GR|VQ37=VQ37VHR|VK56|SR20VE|B20|12A|26B|M20|M30|S14|S38|S50|N63|N52|OM606|1HZ|L28|LT2",
      "2T-G|18R-G|3T-GTE|4E-FTE|S20|FJ20=FJ20ET|4A-GZE|K6A|F6A|EG33|C30A|C32B|M88|1LR=1LR-GUE",
    ],
  },
  {
    id: "toyota",
    q: "Name a Toyota model",
    hint: "Sold anywhere, any year.",
    strip: ["toyota"],
    tiers: [
      "Camry|Corolla|Supra|Prius|RAV4|Tacoma|Tundra|4Runner|Highlander",
      "Sienna|Celica|MR2|Land Cruiser|Sequoia|Avalon|GR86=86|Yaris|C-HR|Venza|FJ Cruiser|Matrix|Echo|Mirai|Crown|bZ4X",
      "GR Corolla|AE86=Corolla AE86=Trueno|Solara|Tercel|Cressida|T100|Previa|Paseo|Chaser|Mark II=Mark 2|Hilux|GR Yaris|Corolla Cross|Grand Highlander",
      "Soarer|Aristo|Altezza|Century|Starlet|Sera|Corona|Alphard|Vellfire|HiAce|Fortuner|Prado=Land Cruiser Prado|Celsior|Verossa|Cresta|iQ|bB|Estima|Harrier|Mega Cruiser",
      "2000GT|Sports 800|Toyopet Crown|Publica|Stout|MR-S|Cavalier|WiLL Vi|Opa",
    ],
  },
  {
    id: "honda",
    q: "Name a Honda or Acura model",
    hint: "Sold anywhere, any year.",
    strip: ["honda", "acura"],
    tiers: [
      "Civic|Accord|CR-V|Pilot|Odyssey|NSX|S2000",
      "Integra|Fit|HR-V|Ridgeline|Prelude|Passport|Element|Insight|TLX|MDX|RDX|Del Sol=CRX del Sol|CRX",
      "Civic Type R=Type R|Civic Si=Si|RSX|TSX|TL|Legend|Crosstour|CR-Z|ZDX|ILX|RLX|Vigor|Prologue",
      "Beat|S660|Integra Type R|City|Jazz|Stream|Today|Life|N-Box|Vamos|Acty|Torneo|Inspire|Stepwgn=Step Wagon|Elysion|Freed|Clarity|EL|CSX|SLX|Ascot|Rafaga|Logo",
      "S500|S600|S800|N360|N600|T360|Z600|Quint|Concerto|Domani|Orthia|Capa|Edix|Mobilio|Zest|Airwave|Crossroad|That's",
    ],
  },
  {
    id: "nissan",
    q: "Name a Nissan or Datsun model",
    hint: "Sold anywhere, any year.",
    strip: ["nissan", "datsun"],
    tiers: [
      "Altima|GT-R=GTR|Sentra|Maxima|350Z|370Z|Rogue|Frontier|Pathfinder|Skyline",
      "Z|240SX|300ZX|Titan|Armada|Murano|Xterra|Leaf|Juke|Versa|Kicks|Silvia|240Z|Quest|Cube",
      "280Z|280ZX|260Z|Stagea|Laurel|Cefiro|200SX|NX=NX2000|Pulsar|Patrol|Ariya|Hardbody|510|Fairlady=Fairlady Z|180SX",
      "Bluebird|Cedric|Gloria|Cima|President|Gazelle|Leopard|Sunny|Micra=March|Figaro|Pao|S-Cargo|Be-1|Rasheen|Primera|Stanza|Axxess|Elgrand|Navara|Qashqai|X-Trail|620|720|Sakura",
      "Exa|Lucino|Tsuru|Prairie|Avenir|Wingroad|Langley|Homy|R390|Tiida",
    ],
  },
  {
    id: "mazda",
    q: "Name a Mazda model",
    hint: "Sold anywhere, any year.",
    strip: ["mazda"],
    tiers: [
      "Miata=MX-5=MX-5 Miata|RX-7|RX-8|Mazda3=3|CX-5|Mazda6=6",
      "CX-30|CX-9|CX-50|CX-90|Mazdaspeed3=Speed3|Protegé|MX-6|626|B-Series|Tribute|Millenia|MPV|Mazda2=2|Mazda5=5|RX-3",
      "Cosmo|RX-2|RX-4|Mazdaspeed6=Speed6|Mazdaspeed Protegé=MSP|323|929|MX-3|Navajo|GLC|CX-7|CX-3|Mazdaspeed Miata|Luce",
      "AZ-1=Autozam AZ-1|Eunos Cosmo|Eunos Roadster|Familia|Capella|Savanna|R100|Bongo|Persona|Lantis|Sentia|MX-30|Carol",
      "R360|Parkway|Roadpacer|Rotary Pickup=REPU|Chantez|Porter|Proceed|Etude|Revue|Clef|AZ-Wagon|Laputa",
    ],
  },
  {
    id: "subaru",
    q: "Name a Subaru model",
    hint: "Sold anywhere, any year.",
    strip: ["subaru"],
    tiers: [
      "WRX|WRX STI=STI|Outback|Forester|Impreza|BRZ|Crosstrek",
      "Legacy|Ascent|Baja|Tribeca=B9 Tribeca|SVX|XV|Solterra|BRAT",
      "22B=Impreza 22B|XT|Justy|Loyale|Levorg|S209|GL|DL|360",
      "Alcyone|Leone|Vivio|Sambar|Pleo|Stella|R2|R1|Traviso|Exiga|Lucra|Dias|Domingo|Rex|Trezia|Dex",
      "1000|FF-1|Star|Sumo|Libero|Bighorn",
    ],
  },
  {
    id: "ford",
    q: "Name a Ford model",
    hint: "Sold anywhere, any year.",
    strip: ["ford"],
    tiers: [
      "Mustang|F-150|Explorer|Bronco|Focus|Fusion|Escape|Ranger|Expedition|Raptor=F-150 Raptor|GT",
      "Taurus|Fiesta|Edge|Maverick|Thunderbird|Model T|Crown Victoria=Crown Vic|Escort|Probe|Flex|EcoSport|Mustang Mach-E=Mach-E|F-150 Lightning=Lightning|Transit|Excursion|Super Duty=F-250=F-350",
      "Falcon|Fairlane|Galaxie|Torino=Gran Torino|Pinto|Model A|Bronco Sport|Contour|Five Hundred|Freestyle|Windstar|Aerostar|Courier|Ranchero|Sierra|Capri|Focus RS|Fiesta ST|Shelby GT500=GT500|Fox Body=Fox Body Mustang|GT40|Puma|Kuga",
      "Granada|Cortina|Anglia|Zephyr|Consul|Zodiac|Fairmont|LTD|Tempo|Festiva|Aspire|Ka|Mondeo|Scorpio|Escort RS Cosworth=Escort Cosworth|RS200|Sierra Cosworth=Cosworth|Elite",
      "Model K|Model N|Durango|EXP|Laser|Telstar|Corsair|Ikon|Galaxy|Tourneo|Territory|Everest|Bantam|Cougar",
    ],
  },
  {
    id: "chevy",
    q: "Name a Chevrolet model",
    hint: "Sold anywhere, any year.",
    strip: ["chevrolet", "chevy"],
    tiers: [
      "Camaro|Corvette|Silverado|Impala|Malibu|Tahoe|Suburban|Equinox|Chevelle",
      "Nova|El Camino|Bel Air|Monte Carlo|Blazer|Colorado|Cruze|Trailblazer|Traverse|Bolt|Volt|Cavalier|Caprice|S-10|Avalanche|Spark|Sonic|Trax|HHR",
      "Corvair|Biscayne|Cobalt|Beretta|Lumina|Astro|SSR|Celebrity|Citation|Chevette|Vega|Monza|Corsica|Uplander|Express|Tracker|Aveo|Nomad|Apache|C10|K5 Blazer=K5",
      "Delray|Fleetline|Styleline|Kingswood|Brookwood|Townsman|Greenbrier|Lumina APV=APV|Venture|Prizm|Metro|Optra|Epica|Orlando|Captiva|Niva|Opala|Sprint|Spectrum|LUV|Stylemaster|Fleetmaster",
      "Master Deluxe|Superior|Kodiak|Agile|Celta|Onix|Classic Six|Baby Grand",
    ],
  },
  {
    id: "bmw",
    q: "Name a BMW model",
    hint: "Series, M cars, chassis codes like E30 count.",
    strip: ["bmw"],
    tiers: [
      "M3|M5|3 Series=3er|5 Series|X5|M4|i8|7 Series|X3",
      "M2|Z4|X6|X1|X7|i3|1 Series|2 Series|4 Series|6 Series|8 Series|M8|X5 M|M6|iX|i4|XM|X2|X4|E30|2002",
      "Z3|335i|330i|328i|325i|M340i|M550i|1M=1 Series M|Z8|M Coupe=Clown Shoe|E46|E36|E39|E90|E92|i7|i5|M235i",
      "507|M1|850i=850CSi|840i|Z1|3.0 CSL=CSL|M635CSi|Isetta|F80|G80|E28|E34|E24",
      "3200 CS|503|501|502|Dixi|700|Neue Klasse=New Class|1600 GT|2000 CS|3.0 CS|E9",
    ],
  },
  {
    id: "porsche",
    q: "Name a Porsche model",
    hint: "Model names and numbers both count.",
    strip: ["porsche"],
    tiers: [
      "911|Cayenne|Macan|Panamera|Taycan|Boxster|Cayman",
      "911 GT3=GT3|911 Turbo=Turbo|Carrera GT|918 Spyder=918|944|928|914|356|718|GT2 RS=GT2|GT3 RS",
      "924|968|959|912|993|964|996|997|991|992|930|Speedster|Targa|911 Dakar=Dakar|Cayman GT4=GT4|550 Spyder=550",
      "901|908|917|935=Moby Dick|956|962|919|906|904|911 R|911 GT1=GT1|961|Carrera RS=2.7 RS",
      "597 Jagdwagen=Jagdwagen|Porsche Junior=Junior|Type 64=64|989|911 Sport Classic=Sport Classic",
    ],
  },
  {
    id: "vw",
    q: "Name a Volkswagen model",
    hint: "Sold anywhere, any year.",
    strip: ["volkswagen", "vw"],
    tiers: [
      "Beetle=Bug|Golf|GTI=Golf GTI|Jetta|Passat|Tiguan|Atlas",
      "Golf R|Bus=Microbus=Type 2|Rabbit|Touareg|CC|Arteon|Taos|ID.4|Scirocco|Corrado|Eos|Routan|Phaeton|Polo|Karmann Ghia|Thing=Type 181|Vanagon|Eurovan|GLI=Jetta GLI|Cabrio=Cabriolet|ID. Buzz",
      "Fox|Quantum|Dasher|Up|Amarok|Caddy|Touran|Sharan|Lupo|Type 3=Squareback|Atlas Cross Sport|Alltrack=Golf Alltrack|SportWagen",
      "Santana|Gol|Parati|Saveiro|Bora|Vento|Iltis|Schwimmwagen|Kübelwagen|Brasilia|SP2|T-Roc|T-Cross|Golf Country|Rallye Golf",
      "K70|411|412|Nivus|Virtus|Voyage|Logus|Pointer|Apollo|XL1|Golf Harlequin=Harlequin",
    ],
  },
  {
    id: "trucks",
    q: "Name a pickup truck",
    hint: "Model, or make and model.",
    strip: [],
    tiers: [
      "Ford F-150=F-150|Chevy Silverado=Silverado=Chevrolet Silverado|Ram 1500=Ram|Toyota Tacoma=Tacoma|Toyota Tundra=Tundra|Tesla Cybertruck=Cybertruck|Ford Raptor=Raptor=F-150 Raptor",
      "GMC Sierra=Sierra|Chevy Colorado=Colorado|GMC Canyon=Canyon|Nissan Frontier=Frontier|Nissan Titan=Titan|Ford Ranger=Ranger|Honda Ridgeline=Ridgeline|Jeep Gladiator=Gladiator|Ford Maverick=Maverick|Hyundai Santa Cruz=Santa Cruz|Rivian R1T=R1T|F-150 Lightning=Lightning|Hummer EV|Chevy El Camino=El Camino|Ram TRX=TRX|Ford Super Duty=Super Duty=F-250=F-350|Toyota Hilux=Hilux",
      "Chevy S-10=S-10|Dodge Dakota=Dakota|Chevy Avalanche=Avalanche|GMC Sonoma=Sonoma|Ford Ranchero=Ranchero|Nissan Hardbody=Hardbody|Toyota T100=T100|Subaru Brat=Brat|Subaru Baja=Baja|Chevy SSR=SSR|GMC Syclone=Syclone|Explorer Sport Trac=Sport Trac|Lincoln Mark LT=Mark LT|Lil' Red Express|Dodge Rampage=Rampage|Chevy C10=C10|Dodge Power Wagon=Power Wagon|Mitsubishi Raider=Raider|Mazda B-Series=B-Series|Nissan Navara=Navara|VW Amarok=Amarok",
      "Lincoln Blackwood=Blackwood|Cadillac Escalade EXT=Escalade EXT|Isuzu Hombre=Hombre|Isuzu D-Max=D-Max|Mitsubishi L200=L200=Triton|Ford Courier=Courier|Chevy LUV=LUV|VW Rabbit Pickup=Rabbit Pickup|Dodge Ram 50=Ram 50|Mitsubishi Mighty Max=Mighty Max|Datsun 620|Datsun 720|Chevy 3100=3100|Studebaker Champ=Champ|Jeep Comanche=Comanche",
      "Jeep FC=Forward Control|Toyota Stout=Stout|Holden Ute=Ute|Ford Bantam=Bantam|Mitsubishi Strada=Strada|Tata Xenon=Xenon|Great Wall Wingle=Wingle",
    ],
  },
];
