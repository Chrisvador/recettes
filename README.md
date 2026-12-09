# Mes recettes

Livre de recettes du foyer, installable (iPhone, iPad, ordinateur) : recettes avec photo, portions ajustables, mode cuisine pas à pas avec minuteurs, fiche Big Green Egg, réalisations notées (carnet).

Import automatique : photo ou scan d'une page, PDF, lien web, texte ou simple idée, avec des consignes (« pour 6 », « version Big Green Egg »…). La fonction Supabase `recette` (dossier `supabase/functions`) lit le document avec Claude et rédige la recette ; « Faire évoluer » adapte une recette existante. Nécessite le secret `ANTHROPIC_API_KEY` (déjà utilisé par la cave). Modèle réglable par le secret `ANTHROPIC_MODEL_RECETTE`.

Données dans Supabase (projet « perso », tables `rec_recettes` et `rec_realisations`, stockage privé `recettes`). Même foyer et mêmes comptes que la cave et Mes chats.

Passerelle avec la cave : « Accords avec la cave » propose des bouteilles en stock (fonction `analyse-vin` de la cave) avec un lien direct vers chaque vin dans l'app cave.
