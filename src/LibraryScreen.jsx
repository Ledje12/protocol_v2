import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  PHOTO_CATEGORY,
  PhotoCategoryButton,
  PhotoChallengeList,
  usePhotoChallenges,
} from "./PhotoChallenges.jsx";

import { BackIcon } from "./ScreenHeader.jsx";
import { fillNames } from "./personalise.js";
import { INTENSITY_LEVELS, levelForIntensity, levelRank } from "./gameConstants.js";
import { humanError } from "./networkError.js";
import { cardToyBanner, toyAvailable, useLovenseToys } from "./lovense.jsx";


/* =========================================================
   CONSTANTS
   ========================================================= */

const TYPE_FILTERS = [
  {
    value: "action",
    label: "Actions",
  },
  {
    value: "truth",
    label: "Vérités",
  },
  {
    value: "duel",
    label: "Duels",
  },
  {
    value: "scene",
    label: "Scènes",
  },
];

// filtre par niveau (Taquin, Coquin, Indécent) : valeur = rang
const INTENSITY_FILTERS = INTENSITY_LEVELS.map((level) => ({
  value: level.rank,
  label: level.title,
}));


/* =========================================================
   HELPERS
   ========================================================= */

function normaliseSearchText(
  value
) {
  return String(value || "")
    .toLocaleLowerCase("fr")
    .normalize("NFD")
    .replace(
      /[\u0300-\u036f]/g,
      ""
    );
}

function getTypeLabel(
  type
) {
  switch (type) {
    case "action":
      return "ACTION";

    case "truth":
      return "VÉRITÉ";

    case "duel":
      return "DUEL";

    case "scene":
      return "SCÈNE";

    default:
      return String(
        type || "CARTE"
      ).toUpperCase();
  }
}


/* =========================================================
   LIBRARY SCREEN
   ========================================================= */

/* Supabase renvoie au plus 1 000 lignes par requête : la
   bibliothèque officielle est chargée par pages. */
const PAGE_SIZE = 1000;

async function fetchOfficialCards(supabase) {
  const rows = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("protocol_cards")
      .select("*")
      .eq("library_version", "v1")
      .eq("active", true)
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      return { data: null, error };
    }

    rows.push(...(data || []));

    if (!data || data.length < PAGE_SIZE) {
      return { data: rows, error: null };
    }
  }
}

/* catégories : les cartes perso d'abord, les familles non
   rangées à la fin */
const STYLE_FILTERS = [
  { value: "vanilla", label: "Vanilla" },
  { value: "kinky", label: "Kinky" },
];

// tri alphabétique à la française (accents et casse ignorés)
const byTitle = (a, b) =>
  String(a.title || "").localeCompare(
    String(b.title || ""),
    "fr",
    { sensitivity: "base" }
  );

// « Toutes » = liste vide ; retoucher un filtre actif le retire
const toggleIn = (list, value) =>
  list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];

const OWN_CATEGORY = "Vos cartes";

// cartes notées 🔥 par vous deux (en plus de leur catégorie)
const FAVORITES_CATEGORY = "Nos favoris";

// cartes que j'ai notées 🔥, moi seul (mes avis restent privés)
const MY_FIRE_CATEGORY = "Mes coups de cœur";

const RATING_ICONS = {
  fire: "🔥",
  like: "👍",
  dislike: "👎",
};
const OTHER_CATEGORY = "Autres";

/* filtres et catégorie retenus le temps de la session (ouvrir
   une carte puis revenir ne remet pas tout à zéro) */
const VIEW_KEY = "protocol-library-view";

function readSavedView() {
  try {
    return JSON.parse(sessionStorage.getItem(VIEW_KEY)) || {};
  } catch {
    return {};
  }
}

/* Une rangée de filtres : « Toutes » vide la sélection, chaque
   option s'ajoute ou se retire d'un toucher. */
function FilterRow({ label, options, selected, onChange }) {
  return (
    <div className="library-filter-block">
      <span className="library-filter-label">
        {label}
      </span>

      <div className="library-filter-row">
        <button
          type="button"
          className={
            selected.length === 0
              ? "library-filter active"
              : "library-filter"
          }
          aria-pressed={selected.length === 0}
          onClick={() => onChange([])}
        >
          Toutes
        </button>

        {options.map((filter) => (
          <button
            key={filter.value}
            type="button"
            className={
              selected.includes(filter.value)
                ? "library-filter active"
                : "library-filter"
            }
            aria-pressed={selected.includes(filter.value)}
            onClick={() =>
              onChange(toggleIn(selected, filter.value))
            }
          >
            {filter.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function LibraryScreen({
  supabase,
  profile,
  couple,
  onBack,
  onOpenCard,
}) {
  const [cards, setCards] =
    useState([]);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const [savedView] =
    useState(readSavedView);

  const [search, setSearch] =
    useState(savedView.search || "");

  const [
    selectedTypes,
    setSelectedTypes,
  ] = useState(
    Array.isArray(savedView.types) ? savedView.types : []
  );

  const [
    selectedIntensities,
    setSelectedIntensities,
  ] = useState(
    // anciens filtres 1 à 5 : seuls les rangs 1 à 3 restent valables
    Array.isArray(savedView.intensities)
      ? savedView.intensities.filter((value) => value >= 1 && value <= 3)
      : []
  );

  // vanilla / kinky (null = toutes)
  const [
    selectedStyle,
    setSelectedStyle,
  ] = useState(savedView.style || null);

  /* La catégorie ouverte vit dans l'historique du navigateur : le
     swipe retour (ou le bouton retour) ramène à la liste des
     catégories au lieu de quitter la bibliothèque. */
  const [
    selectedCategory,
    setSelectedCategory,
  ] = useState(() => window.history.state?.libCat || null);

  const openCategory = (name) => {
    window.history.pushState(
      { ...(window.history.state || {}), libCat: name },
      "",
      window.location.href
    );
    setSelectedCategory(name);
    window.scrollTo(0, 0);
  };

  const closeCategory = () => {
    if (window.history.state?.libCat) {
      window.history.back();
    } else {
      setSelectedCategory(null);
    }
  };

  useEffect(() => {
    const onPop = () => {
      setSelectedCategory(window.history.state?.libCat || null);
      window.scrollTo(0, 0);
    };

    // nouvel appui sur « Cartes » : retour à la bibliothèque de départ
    const onReselect = (event) => {
      if (event.detail !== "library") {
        return;
      }

      setSearch("");

      if (window.history.state?.libCat) {
        window.history.back();
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };

    window.addEventListener("popstate", onPop);
    window.addEventListener("protocol:tab-reselect", onReselect);

    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("protocol:tab-reselect", onReselect);
    };
  }, []);

  // mes avis (🔥 👍 👎), affichés dans la liste
  const [ratings, setRatings] =
    useState({});

  useEffect(() => {
    let active = true;

    supabase
      .from("protocol_card_ratings")
      .select("card_source, card_id, rating")
      .then(({ data, error: ratingsError }) => {
        if (!active || ratingsError) {
          return;
        }

        const map = {};

        for (const row of data || []) {
          map[`${row.card_source}-${row.card_id}`] = row.rating;
        }

        setRatings(map);
      });

    return () => {
      active = false;
    };
  }, [supabase]);

  // nos favoris : clés « source-id » (null sans la migration)
  const [favorites, setFavorites] =
    useState(null);

  useEffect(() => {
    let active = true;

    supabase.rpc("get_couple_favorites").then(({ data, error: favoritesError }) => {
      if (active && !favoritesError) {
        setFavorites(
          new Set((data || []).map((row) => `${row.card_source}-${row.card_id}`))
        );
      }
    });

    return () => {
      active = false;
    };
  }, [supabase]);

  const isFavorite = (card) =>
    Boolean(favorites?.has(`${card.card_source || "official"}-${card.id}`));

  const isMyFire = (card) =>
    ratings[`${card.card_source || "official"}-${card.id}`] === "fire";

  // familles -> catégorie (null tant que la table n'existe pas :
  // la bibliothèque reste alors une simple liste)
  const [families, setFamilies] =
    useState(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        VIEW_KEY,
        JSON.stringify({
          search,
          types: selectedTypes,
          intensities: selectedIntensities,
          style: selectedStyle,
        })
      );
    } catch {
      // stockage indisponible : sans conséquence
    }
  }, [
    search,
    selectedTypes,
    selectedIntensities,
    selectedStyle,
  ]);

  useEffect(() => {
    let active = true;

    supabase
      .from("protocol_card_families")
      .select("family_key, category, category_position, style")
      .then(({ data, error: familiesError }) => {
        if (!active) {
          return;
        }

        if (familiesError || !data?.length) {
          setFamilies(null);
          return;
        }

        const map = {};

        for (const row of data) {
          map[row.family_key] = row;
        }

        setFamilies(map);
      });

    return () => {
      active = false;
    };
  }, [supabase]);

  const lovense = useLovenseToys(supabase);

  // filtres repliés par défaut : les cartes d'abord
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterCount =
    (selectedStyle ? 1 : 0) + selectedTypes.length + selectedIntensities.length;


  /* =======================================================
    RECIPIENT
    ======================================================= */

  const recipient =
    couple?.partner ||
    null;


  const partnerName =
    recipient?.display_name ||
    "ton partenaire";


  const myName =
    profile?.display_name ||
    "toi";


  const partnerSex =
    recipient?.sex ||
    null;

  const mySex =
    profile?.sex ||
    null;

  // bandeau Lovense : à qui sont le Lush et l'anneau
  const lovenseNames = {
    female:
      mySex === "female" ? myName : partnerSex === "female" ? partnerName : null,
    male:
      mySex === "male" ? myName : partnerSex === "male" ? partnerName : null,
  };


  /* =======================================================
     LOAD CARDS
     ======================================================= */

  useEffect(() => {
    let active = true;

    const loadCards =
      async () => {

        try {

          setLoading(true);
          setError("");


          const [
            officialResult,
            customResult,
          ] =
            await Promise.all([

              fetchOfficialCards(supabase),
              supabase
                .from(
                  "protocol_custom_cards"
                )
                .select("*")
                .eq(
                  "couple_id",
                  couple?.id ||
                    couple?.couple_id
                )
                .eq(
                  "active",
                  true
                )
                .is(
                  "deleted_at",
                  null
                )
                .order(
                  "id",
                  {
                    ascending: true,
                  }
                ),

            ]);


          if (
            officialResult.error
          ) {
            throw officialResult.error;
          }


          if (
            customResult.error
          ) {
            throw customResult.error;
          }


          if (!active) {
            return;
          }


          const officialCards =
            (
              officialResult.data ||
              []
            ).map(
              (card) => ({
                ...card,

                card_source:
                  "official",
              })
            );


          const customCards =
            (
              customResult.data ||
              []
            ).map(
              (card) => ({
                ...card,

                card_source:
                  "custom",

                lovense_mode:
                  null,

                lovense_action:
                  null,

                lovense_toy:
                  null,
              })
            );


          const allCards = [
            ...officialCards,
            ...customCards,
          ];


          /* toutes les cartes sont visibles ; celles prévues pour
             l'autre sexe se lisent du point de vue de celui qui
             les jouerait (rôles inversés) et ne s'envoient pas */
          const personalised =
            allCards.map((card) => {
              const compatible =
                !card.target_sex ||
                !partnerSex ||
                card.target_sex === partnerSex;

              const doer =
                compatible ? partnerName : myName;

              const other =
                compatible ? myName : partnerName;

              /* la carte s'adresse à la personne qui la jouera :
                 {{me}} = elle, {{other}} = l'autre */
              const doerSex = compatible ? partnerSex : mySex;
              const otherSex = compatible ? mySex : partnerSex;

              const displayPrompt = fillNames(
                card.prompt,
                {
                  active: doer,
                  partner: other,
                  me: doer,
                  other,
                },
                {
                  active: doerSex,
                  partner: otherSex,
                  me: doerSex,
                  other: otherSex,
                }
              );

              return {
                ...card,
                compatible,
                displayPrompt,
              };
            });


          setCards(
            personalised
          );


        } catch (err) {

          console.error(
            "LIBRARY LOAD ERROR:",
            err
          );


          if (active) {

            setError(
              humanError(err, err?.message || "Impossible de charger la bibliothèque.")
            );

          }


        } finally {

          if (active) {
            setLoading(false);
          }

        }

      };


    loadCards();


    return () => {
      active = false;
    };

  }, [
    supabase,
    partnerName,
    myName,
    partnerSex,
    mySex,
    couple?.id,
    couple?.couple_id,
  ]);


  /* =======================================================
     FILTERING
     ======================================================= */

  const filteredCards =
    useMemo(() => {
      const searchValue =
        normaliseSearchText(
          search
        );

      return cards.filter(
        (card) => {
            if (
              card.lovense_mode ===
                "required" &&
              (
                lovense.loading ||
                !toyAvailable(
                  card.lovense_toy,
                  lovense.has
                )
              )
            ) {
              return false;
            }
          if (
            selectedTypes.length > 0 &&
            !selectedTypes.includes(card.type)
          ) {
            return false;
          }

          if (
            selectedIntensities.length > 0 &&
            !selectedIntensities.includes(
              levelRank(card.intensity)
            )
          ) {
            return false;
          }

          // vanilla / kinky : seules les cartes classées
          // (familles connues) entrent dans ces filtres
          if (
            selectedStyle &&
            families?.[card.family_key]?.style !== selectedStyle
          ) {
            return false;
          }

          if (
            !searchValue
          ) {
            return true;
          }

          const haystack =
            normaliseSearchText(
              [
                card.title,
                card.displayPrompt,
                card.type,
                card.library_key,
              ].join(" ")
            );

          return haystack.includes(
            searchValue
          );
        }
      );
    }, [
      cards,
      search,
      selectedTypes,
      selectedIntensities,
      selectedStyle,
      families,
      lovense.loading,
      lovense.has,
    ]);

  /* =======================================================
     CATÉGORIES
     Sans recherche : liste des catégories (nombre de cartes
     selon les filtres actifs), puis les cartes de celle choisie.
     Avec une recherche : toutes les cartes trouvées.
     ======================================================= */

  const categoryOf = (card) => {
    if (card.card_source === "custom") {
      return { name: OWN_CATEGORY, position: 0 };
    }

    const family = families?.[card.family_key];

    return family
      ? { name: family.category, position: family.category_position }
      : { name: OTHER_CATEGORY, position: 999 };
  };

  const isSearching =
    normaliseSearchText(search) !== "";

  const categories =
    useMemo(() => {
      if (!families) {
        return [];
      }

      const byName = new Map();

      for (const card of filteredCards) {
        const { name, position } = categoryOf(card);
        const entry = byName.get(name) || { name, position, count: 0 };
        entry.count += 1;
        byName.set(name, entry);
      }

      // toujours visible, même vide : on découvre comment la remplir
      if (favorites) {
        byName.set(FAVORITES_CATEGORY, {
          name: FAVORITES_CATEGORY,
          count: filteredCards.filter(isFavorite).length,
        });
      }

      byName.set(MY_FIRE_CATEGORY, {
        name: MY_FIRE_CATEGORY,
        count: filteredCards.filter(isMyFire).length,
      });

      // toutes les catégories de A à Z
      return [...byName.values()].sort(
        (a, b) =>
          a.name.localeCompare(b.name, "fr", { sensitivity: "base" })
      );
    // categoryOf ne dépend que de families
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filteredCards, families, favorites, ratings]);

  // défis photo (jeu « À distance ») : catégorie à part
  const photoChallenges = usePhotoChallenges(supabase);
  const photoView =
    !isSearching && selectedCategory === PHOTO_CATEGORY;

  const showCategories =
    Boolean(families) && !isSearching && !selectedCategory;

  const visibleCards =
    (
      families && !isSearching && selectedCategory
        ? filteredCards.filter((card) =>
            selectedCategory === FAVORITES_CATEGORY
              ? isFavorite(card)
              : selectedCategory === MY_FIRE_CATEGORY
                ? isMyFire(card)
                : categoryOf(card).name === selectedCategory
          )
        : [...filteredCards]
    ).sort(byTitle);


  /* =======================================================
     RENDER
     ======================================================= */

  return (
    <main className="library-page">

      <header className="library-topbar">

        <button
          type="button"
          className="library-back"
          onClick={onBack}
          aria-label="Retour"
        >
          <BackIcon />
        </button>

        <div className="library-heading">

          <span className="library-logo">
            PROTOCOL
          </span>

          <span className="library-target">
            Pour {partnerName}
          </span>

        </div>

      </header>


      <section className="library-content">

        {/* =========================================
            INTRO
            ========================================= */}

        {/* dans une catégorie, son nom remplace le grand titre */}
        {!(families && selectedCategory && !isSearching) && (
        <section className="library-intro">

          <p className="kicker">
            Bibliothèque
          </p>

          <h1>
            Trouve
            <br />
            l’idée parfaite.
          </h1>

          <p className="intro">
            Les cartes affichées sont préparées
            pour{" "}
            <strong>
              {partnerName}
            </strong>
            .
          </p>

        </section>
        )}


        {/* =========================================
            CONTROLS
            ========================================= */}

        {!photoView && (
        <section className="library-controls">

          <label className="library-search">

            <span
              className="library-search-icon"
              aria-hidden="true"
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              >
                <circle cx="11" cy="11" r="6.5" />
                <path d="m16 16 4 4" />
              </svg>
            </span>

            <input
              type="search"
              value={search}
              onChange={(event) =>
                setSearch(
                  event.target.value
                )
              }
              placeholder="Chercher une carte..."
              autoComplete="off"
            />

          </label>


          <button
            type="button"
            className={filtersOpen ? "library-filters-toggle is-open" : "library-filters-toggle"}
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            Filtres
            {activeFilterCount > 0 && <span>{activeFilterCount}</span>}
          </button>

          {filtersOpen && (
          <>
          {families && (
            <FilterRow
              label="Style"
              options={STYLE_FILTERS}
              selected={selectedStyle ? [selectedStyle] : []}
              onChange={(values) =>
                // un seul style à la fois : le dernier touché
                setSelectedStyle(
                  values.length ? values[values.length - 1] : null
                )
              }
            />
          )}

          <FilterRow
            label="Type"
            options={TYPE_FILTERS}
            selected={selectedTypes}
            onChange={setSelectedTypes}
          />

          <FilterRow
            label="Intensité"
            options={INTENSITY_FILTERS}
            selected={selectedIntensities}
            onChange={setSelectedIntensities}
          />
          </>
          )}



        </section>
        )}


        {/* =========================================
            RESULT SUMMARY
            ========================================= */}

        {families &&
          !isSearching &&
          selectedCategory && (
            <div className="library-category-head">
              <button
                type="button"
                className="library-category-back"
                onClick={closeCategory}
              >
                <span aria-hidden="true">←</span>
                {" "}Toutes les catégories
              </button>

              <h2>{selectedCategory}</h2>
            </div>
          )}

        {photoView && photoChallenges && (
          <PhotoChallengeList
            supabase={supabase}
            challenges={photoChallenges}
            partnerName={partnerName}
            partnerSex={partnerSex}
            myName={myName}
          />
        )}

        {!photoView && (
        <div className="library-results-meta">

          <span className="library-count">
            {loading
              ? "Chargement…"
              : showCategories
                ? `${filteredCards.length} cartes · ${categories.filter((category) => category.name !== FAVORITES_CATEGORY && category.name !== MY_FIRE_CATEGORY).length} catégories`
                : `${visibleCards.length} carte${
                    visibleCards.length > 1
                      ? "s"
                      : ""
                  }`}
          </span>

          {!loading &&
            !error &&
            visibleCards.length > 0 && (

              <span
                className="library-results-line"
                aria-hidden="true"
              />

            )}

        </div>
        )}


        {error && (
          <p className="error">
            {error}
          </p>
        )}


        {!photoView &&
          !loading &&
          !error &&
          visibleCards.length === 0 && (

            <div className="library-empty">

              <span className="library-empty-symbol">
                <span className="protocol-diamond" aria-hidden="true" />
              </span>

              <p>
                {selectedCategory === FAVORITES_CATEGORY &&
                !isSearching &&
                favorites?.size === 0
                  ? "Pas encore de favoris. Une carte notée 🔥 par vous deux pendant une partie viendra se ranger ici."
                  : selectedCategory === MY_FIRE_CATEGORY &&
                    !isSearching &&
                    !Object.values(ratings).includes("fire")
                    ? "Pas encore de 🔥. Les cartes que tu notes 🔥, en partie ou depuis la bibliothèque, viendront se ranger ici. Personne d’autre ne les voit."
                    : "Aucune carte ne correspond à ces filtres."}
              </p>

            </div>

          )}


        {/* =========================================
            CARDS
            ========================================= */}

        {!photoView &&
          !loading &&
          !error && (

            showCategories ? (
            <div className="library-categories">
              {[
                ...categories,
                // les défis photo n'ont ni style, ni type, ni intensité :
                // ils disparaissent dès qu'un filtre est actif
                ...(photoChallenges?.length > 0 && activeFilterCount === 0
                  ? [{ name: PHOTO_CATEGORY, count: photoChallenges.length, photo: true }]
                  : []),
              ]
                // toutes les catégories de A à Z, défis photo compris
                .sort((a, b) =>
                  a.name.localeCompare(b.name, "fr", { sensitivity: "base" })
                )
                .map((category) => category.photo ? (
                <PhotoCategoryButton
                  key={category.name}
                  count={category.count}
                  onOpen={() => {
                    openCategory(PHOTO_CATEGORY);
                  }}
                />
              ) : (
                <button
                  key={category.name}
                  type="button"
                  className="library-category"
                  onClick={() => {
                    openCategory(category.name);
                  }}
                >
                  <span className="library-category-name">
                    {category.name}
                  </span>

                  <span className="library-category-count">
                    {category.count}
                  </span>

                  <span
                    className="library-category-arrow"
                    aria-hidden="true"
                  >
                    →
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="library-list">

              {visibleCards.map(
                (card) => (

                  <button
                    key={card.id}
                    type="button"
                    data-type={card.type}
                    className={
                      `library-card ` +
                      `library-card-${card.type} ` +
                      `library-card-intensity-${card.intensity}`
                    }
                    onClick={() =>
                      onOpenCard?.({
                        cardId:
                          card.id,

                        cardSource:
                          card.card_source ||
                          "official",
                      })
                    }
                  >

                    <div className="library-card-accent" />


                    <div className="library-card-header">

                      <div className="library-card-type-group">

                        <span className="library-card-type">
                          {getTypeLabel(
                            card.type
                          )}
                        </span>

                        {card.card_source ===
                          "custom" && (

                          <span className="library-card-personal-badge">
                            perso
                          </span>

                        )}

                      </div>


                      {!card.compatible && (
                        <span className="library-card-for-me">
                          Pour toi
                        </span>
                      )}

                      {ratings[`${card.card_source || "official"}-${card.id}`] && (
                        <span
                          className="library-card-rating"
                          aria-label="Ton avis"
                        >
                          {RATING_ICONS[
                            ratings[`${card.card_source || "official"}-${card.id}`]
                          ]}
                        </span>
                      )}

                      <span className="library-card-id">

                        {card.card_source ===
                          "custom"
                          ? `#P${card.id}`
                          : `#${card.id}`}

                      </span>

                    </div>


                    <h2 className="library-card-title">
                      {card.title}
                    </h2>


                    {card.lovense_mode &&
                      toyAvailable(
                        card.lovense_toy,
                        lovense.has
                      ) && (

                        <div className="library-card-lovense">

                          <span className="library-card-lovense-dot" />

                          <span>
                            {cardToyBanner(
                              card.lovense_toy,
                              lovense.has,
                              lovenseNames
                            )}
                          </span>

                        </div>

                      )}


                    <p className="library-card-prompt">
                      {card.displayPrompt}
                    </p>


                    <div className="library-card-footer">

                      <div
                        className="library-card-intensity"
                        aria-label={levelForIntensity(card.intensity).title}
                      >

                        {INTENSITY_LEVELS.map(
                          (level) => (

                            <span
                              key={level.rank}
                              className={
                                level.rank <=
                                levelRank(card.intensity)
                                  ? "is-active"
                                  : ""
                              }
                            />

                          )
                        )}

                      </div>

                      <span className="library-card-open">
                        →
                      </span>

                    </div>

                  </button>

                )
              )}

            </div>
          )

          )}

      </section>

    </main>
  );
}