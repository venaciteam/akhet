//! Pose dans l'exécutable l'icône et la description visible dans
//! Propriétés > Détails.

use std::path::Path;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let icone = Path::new(env!("CARGO_MANIFEST_DIR")).join("../assets/logo/akhet.ico");
    println!("cargo:rerun-if-changed={}", icone.display());
    println!("cargo:rerun-if-changed=build.rs");

    let version = env!("CARGO_PKG_VERSION");
    let mut nombres: Vec<u16> = version.split(['.', '-', '+']).take(3).map(|n| n.parse().unwrap_or(0)).collect();
    nombres.resize(3, 0);
    let virgules = format!("{},{},{},0", nombres[0], nombres[1], nombres[2]);
    let rc = format!(
        r#"#pragma code_page(65001)
1 ICON "{}"
1 VERSIONINFO
FILEVERSION {virgules}
PRODUCTVERSION {virgules}
FILEFLAGSMASK 0x3fL
FILEFLAGS 0x0L
FILEOS 0x40004L
FILETYPE 0x1L
FILESUBTYPE 0x0L
BEGIN
    BLOCK "StringFileInfo"
    BEGIN
        BLOCK "040C04B0"
        BEGIN
            VALUE "CompanyName", "Venacity"
            VALUE "FileDescription", "Akhet"
            VALUE "FileVersion", "{version}"
            VALUE "InternalName", "akhet"
            VALUE "OriginalFilename", "Akhet.exe"
            VALUE "ProductName", "Akhet"
            VALUE "ProductVersion", "{version}"
        END
    END
    BLOCK "VarFileInfo"
    BEGIN
        VALUE "Translation", 0x40C, 1200
    END
END
"#,
        icone.display().to_string().replace('\\', "\\\\")
    );
    let sortie = Path::new(&std::env::var("OUT_DIR")?).join("akhet.rc");
    std::fs::write(&sortie, rc)?;
    embed_resource::compile(&sortie, embed_resource::NONE).manifest_optional()?;
    Ok(())
}
